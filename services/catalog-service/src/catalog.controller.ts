import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, CurrentUserInfo, Roles } from './platform/auth';
import { db, query, queryOne, tx } from './platform/db';
import { badRequest, notFound } from './platform/errors';
import { enqueueEvent } from './platform/events';
import {
  TIMEZONE,
  getTrip,
  insertRoute,
  insertTrain,
  listRoutes,
  listStations,
  listTrains,
  listTripsBetween,
  quote,
  searchTrips,
  seatMap,
} from './catalog.repo';

const SeatClass = z.enum(['FIRST', 'BUSINESS', 'ECONOMY']);
const Code = z
  .string()
  .trim()
  .min(2)
  .max(12)
  .regex(/^[A-Za-z0-9-]+$/);
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const StationSchema = z.object({
  code: Code,
  name: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  region: z.string().trim().max(80).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const RouteSchema = z.object({
  code: Code,
  name: z.string().trim().min(2).max(120),
  stops: z
    .array(
      z.object({
        stationCode: Code,
        minutesFromOrigin: z.number().int().min(0),
        kmFromOrigin: z.number().min(0),
        dwellMinutes: z.number().int().min(0).max(60).optional(),
      }),
    )
    .min(2),
  fares: z.array(z.object({ class: SeatClass, baseFare: z.number().min(0), pricePerKm: z.number().min(0) })).min(1),
});

const TrainSchema = z.object({
  code: Code,
  name: z.string().trim().min(2).max(80),
  coaches: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(4),
        class: SeatClass,
        rows: z.number().int().min(1).max(30),
        seatsPerRow: z.number().int().min(1).max(6),
      }),
    )
    .min(1),
});

const TripSchema = z.object({ routeId: z.uuid(), trainId: z.uuid(), departureAt: z.iso.datetime({ offset: true }) });

const GenerateSchema = z.object({
  routeId: z.uuid(),
  trainId: z.uuid(),
  times: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1),
  startDate: DateStr,
  days: z.number().int().min(1).max(90),
});

const CancelSchema = z.object({ reason: z.string().trim().min(3).max(300) });
const DelaySchema = z.object({
  minutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  reason: z.string().trim().max(300).optional(),
});

@Controller('stations')
export class StationsController {
  @Get()
  list() {
    return listStations();
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() body: unknown) {
    const s = StationSchema.parse(body);
    return queryOne(
      `INSERT INTO stations (code, name, city, region, lat, lng) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, code, name, city, region, lat, lng`,
      [s.code.toUpperCase(), s.name, s.city, s.region ?? null, s.lat, s.lng],
    );
  }

  @Patch(':id')
  @Roles('ADMIN')
  async update(@Param('id') id: string, @Body() body: unknown) {
    const s = StationSchema.partial().parse(body);
    const row = await queryOne(
      `UPDATE stations SET name = COALESCE($2, name), city = COALESCE($3, city), region = COALESCE($4, region),
         lat = COALESCE($5, lat), lng = COALESCE($6, lng)
       WHERE id = $1 RETURNING id, code, name, city, region, lat, lng`,
      [id, s.name ?? null, s.city ?? null, s.region ?? null, s.lat ?? null, s.lng ?? null],
    );
    if (!row) throw notFound('Station');
    return row;
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    const used = await queryOne(`SELECT 1 FROM route_stops WHERE station_id = $1 LIMIT 1`, [id]);
    if (used) throw badRequest('STATION_IN_USE', 'This station is used by a route');
    await db().query(`DELETE FROM stations WHERE id = $1`, [id]);
  }
}

@Controller('routes')
export class RoutesController {
  @Get()
  list() {
    return listRoutes();
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() body: unknown) {
    const input = RouteSchema.parse(body);
    return tx((c) => insertRoute(c, input));
  }
}

@Controller('trains')
export class TrainsController {
  @Get()
  list() {
    return listTrains();
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() body: unknown) {
    const input = TrainSchema.parse(body);
    return tx((c) => insertTrain(c, input));
  }
}

@Controller('trips')
export class TripsController {
  /** Passenger search when from/to are given, otherwise all trips on the date (admin timetable). */
  @Get()
  async list(@Query('from') from?: string, @Query('to') to?: string, @Query('date') date?: string) {
    const day = DateStr.parse(date ?? new Date().toISOString().slice(0, 10));
    if (from && to) return searchTrips(from, to, day);
    const start = await queryOne<{ s: Date; e: Date }>(
      `SELECT ($1::date)::timestamp AT TIME ZONE $2 AS s, ($1::date + 1)::timestamp AT TIME ZONE $2 AS e`,
      [day, TIMEZONE],
    );
    return listTripsBetween(start!.s, start!.e);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return getTrip(id);
  }

  @Get(':id/seatmap')
  seatmap(@Param('id') id: string) {
    return seatMap(id);
  }

  @Post()
  @Roles('ADMIN')
  async create(@Body() body: unknown) {
    const t = TripSchema.parse(body);
    const row = await queryOne(`INSERT INTO trips (route_id, train_id, departure_at) VALUES ($1, $2, $3) RETURNING id`, [
      t.routeId,
      t.trainId,
      t.departureAt,
    ]);
    return getTrip(row.id);
  }

  /** Creates a repeating timetable, e.g. 06:00 and 14:00 every day for 30 days. */
  @Post('generate')
  @Roles('ADMIN')
  async generate(@Body() body: unknown) {
    const g = GenerateSchema.parse(body);
    const rows = await query(
      `INSERT INTO trips (route_id, train_id, departure_at)
       SELECT $1, $2, (d::date + t::time)::timestamp AT TIME ZONE $6
       FROM generate_series($3::date, $3::date + ($4::int - 1), interval '1 day') AS d, unnest($5::text[]) AS t
       ON CONFLICT (route_id, departure_at) DO NOTHING RETURNING id`,
      [g.routeId, g.trainId, g.startDate, g.days, g.times, TIMEZONE],
    );
    return { created: rows.length };
  }

  @Post(':id/cancel')
  @Roles('ADMIN')
  @HttpCode(200)
  async cancel(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: CurrentUserInfo) {
    const { reason } = CancelSchema.parse(body);
    await tx(async (c) => {
      const res = await c.query(
        `UPDATE trips SET status = 'CANCELLED', cancel_reason = $2 WHERE id = $1 AND status <> 'CANCELLED' RETURNING id`,
        [id, reason],
      );
      if (res.rowCount === 0) throw badRequest('CANNOT_CANCEL', 'Trip not found or already cancelled');
      const trip = await getTrip(id, c);
      await enqueueEvent(c, 'trip.cancelled', {
        tripId: id,
        reason,
        cancelledBy: user.id,
        routeName: trip.route.name,
        trainName: trip.train.name,
        departureAt: trip.departureAt,
      });
    });
    return getTrip(id);
  }

  @Post(':id/delay')
  @Roles('ADMIN')
  @HttpCode(200)
  async delay(@Param('id') id: string, @Body() body: unknown) {
    const { minutes, reason } = DelaySchema.parse(body);
    await tx(async (c) => {
      const res = await c.query(`UPDATE trips SET delay_minutes = $2 WHERE id = $1 RETURNING id`, [id, minutes]);
      if (res.rowCount === 0) throw notFound('Trip');
      const trip = await getTrip(id, c);
      await enqueueEvent(c, 'trip.delayed', {
        tripId: id,
        delayMinutes: minutes,
        reason: reason ?? null,
        source: 'manual',
        routeName: trip.route.name,
        trainName: trip.train.name,
        departureAt: trip.departureAt,
      });
    });
    return getTrip(id);
  }
}

/** Service-to-service endpoints. Not routed by the gateway. */
@Controller('internal/trips')
export class InternalTripsController {
  /** Trips running now or departing soon. Used by the train simulator and tracking service. */
  @Get('active')
  active(@Query('windowMinutes') windowMinutes = '60') {
    const now = Date.now();
    const window = Math.min(Number(windowMinutes) || 60, 24 * 60);
    // Look back far enough to include long trips already under way.
    return listTripsBetween(new Date(now - 12 * 3600_000), new Date(now + window * 60_000)).then((trips) =>
      trips.filter((t) => t.status === 'SCHEDULED' && new Date(t.arrivalAt).getTime() + (t.delayMinutes + 30) * 60_000 > now),
    );
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return getTrip(id);
  }

  @Post(':id/quote')
  @HttpCode(200)
  quote(@Param('id') id: string, @Body() body: unknown) {
    const q = z.object({ fromStation: Code, toStation: Code, seatIds: z.array(z.uuid()).min(1).max(8) }).parse(body);
    return quote(id, q.fromStation.toUpperCase(), q.toStation.toUpperCase(), q.seatIds);
  }
}
