import type { PoolClient } from 'pg';
import { Db, query, queryOne } from './platform/db';
import { badRequest, notFound } from './platform/errors';

export const TIMEZONE = process.env.TIMEZONE ?? 'Africa/Accra';
export const CURRENCY = process.env.CURRENCY ?? 'GHS';
export type SeatClass = 'FIRST' | 'BUSINESS' | 'ECONOMY';

const money = (n: number) => Math.round(n * 100) / 100;
const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

// ---------- stations ----------

export const listStations = () => query(`SELECT id, code, name, city, region, lat, lng FROM stations ORDER BY name`);

export async function stationByCode(code: string, c?: Db) {
  const s = await queryOne(`SELECT id, code, name, city, region, lat, lng FROM stations WHERE code = $1`, [code.toUpperCase()], c);
  if (!s) throw notFound(`Station ${code}`);
  return s;
}

// ---------- routes ----------

export async function listRoutes() {
  const routes = await query(`SELECT id, code, name, is_active AS "isActive" FROM routes ORDER BY code`);
  const stops = await query(
    `SELECT rs.route_id, rs.seq, rs.minutes_from_origin, rs.km_from_origin, s.code, s.name
     FROM route_stops rs JOIN stations s ON s.id = rs.station_id ORDER BY rs.route_id, rs.seq`,
  );
  const fares = await query(`SELECT route_id, class, base_fare, price_per_km FROM fares`);
  return routes.map((r) => ({
    ...r,
    stops: stops
      .filter((s) => s.route_id === r.id)
      .map((s) => ({
        seq: s.seq,
        stationCode: s.code,
        stationName: s.name,
        minutesFromOrigin: s.minutes_from_origin,
        kmFromOrigin: Number(s.km_from_origin),
      })),
    fares: fares
      .filter((f) => f.route_id === r.id)
      .map((f) => ({ class: f.class, baseFare: Number(f.base_fare), pricePerKm: Number(f.price_per_km) })),
  }));
}

export interface RouteInput {
  code: string;
  name: string;
  stops: { stationCode: string; minutesFromOrigin: number; kmFromOrigin: number; dwellMinutes?: number }[];
  fares: { class: SeatClass; baseFare: number; pricePerKm: number }[];
}

export async function insertRoute(c: PoolClient, input: RouteInput) {
  if (input.stops.length < 2) throw badRequest('INVALID_ROUTE', 'A route needs at least two stops');
  const route = (await queryOne(
    `INSERT INTO routes (code, name) VALUES ($1, $2) RETURNING id, code, name`,
    [input.code.toUpperCase(), input.name],
    c,
  ))!;
  for (const [i, stop] of input.stops.entries()) {
    const station = await stationByCode(stop.stationCode, c);
    await c.query(
      `INSERT INTO route_stops (route_id, seq, station_id, minutes_from_origin, km_from_origin, dwell_minutes) VALUES ($1, $2, $3, $4, $5, $6)`,
      [route.id, i + 1, station.id, stop.minutesFromOrigin, stop.kmFromOrigin, stop.dwellMinutes ?? 2],
    );
  }
  for (const f of input.fares) {
    await c.query(`INSERT INTO fares (route_id, class, base_fare, price_per_km) VALUES ($1, $2, $3, $4)`, [
      route.id,
      f.class,
      f.baseFare,
      f.pricePerKm,
    ]);
  }
  return route;
}

// ---------- trains ----------

export async function listTrains() {
  const trains = await query(`SELECT id, code, name, is_active AS "isActive" FROM trains ORDER BY code`);
  const coaches = await query(
    `SELECT id, train_id, code, class, position, seat_rows, seats_per_row FROM coaches ORDER BY train_id, position`,
  );
  return trains.map((t) => ({
    ...t,
    coaches: coaches
      .filter((c) => c.train_id === t.id)
      .map((c) => ({
        id: c.id,
        code: c.code,
        class: c.class,
        position: c.position,
        rows: c.seat_rows,
        seatsPerRow: c.seats_per_row,
        seats: c.seat_rows * c.seats_per_row,
      })),
  }));
}

export interface TrainInput {
  code: string;
  name: string;
  coaches: { code: string; class: SeatClass; rows: number; seatsPerRow: number }[];
}

const SEAT_LETTERS = 'ABCDEF';

export async function insertTrain(c: PoolClient, input: TrainInput) {
  const train = (await queryOne(
    `INSERT INTO trains (code, name) VALUES ($1, $2) RETURNING id, code, name`,
    [input.code.toUpperCase(), input.name],
    c,
  ))!;
  for (const [i, coach] of input.coaches.entries()) {
    const row = (await queryOne(
      `INSERT INTO coaches (train_id, code, class, position, seat_rows, seats_per_row) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [train.id, coach.code, coach.class, i + 1, coach.rows, coach.seatsPerRow],
      c,
    ))!;
    const values: unknown[] = [];
    const placeholders: string[] = [];
    for (let r = 1; r <= coach.rows; r++) {
      for (let s = 1; s <= coach.seatsPerRow; s++) {
        values.push(row.id, `${r}${SEAT_LETTERS[s - 1]}`, r, s);
        const n = values.length;
        placeholders.push(`($${n - 3}, $${n - 2}, $${n - 1}, $${n})`);
      }
    }
    await c.query(`INSERT INTO seats (coach_id, label, seat_row, seat_col) VALUES ${placeholders.join(', ')}`, values);
  }
  return train;
}

// ---------- trips ----------

interface TripRow {
  id: string;
  departure_at: Date;
  status: string;
  delay_minutes: number;
  cancel_reason: string | null;
  route_id: string;
  route_code: string;
  route_name: string;
  train_id: string;
  train_code: string;
  train_name: string;
}

const TRIP_SELECT = `
  SELECT t.id, t.departure_at, t.status, t.delay_minutes, t.cancel_reason,
         r.id AS route_id, r.code AS route_code, r.name AS route_name,
         tr.id AS train_id, tr.code AS train_code, tr.name AS train_name
  FROM trips t JOIN routes r ON r.id = t.route_id JOIN trains tr ON tr.id = t.train_id`;

async function stopsFor(routeIds: string[]) {
  if (routeIds.length === 0) return [];
  return query(
    `SELECT rs.route_id, rs.seq, rs.minutes_from_origin, rs.km_from_origin, rs.dwell_minutes,
            s.id, s.code, s.name, s.city, s.lat, s.lng
     FROM route_stops rs JOIN stations s ON s.id = rs.station_id
     WHERE rs.route_id = ANY($1) ORDER BY rs.route_id, rs.seq`,
    [routeIds],
  );
}

async function faresFor(routeIds: string[]) {
  if (routeIds.length === 0) return [];
  return query(`SELECT route_id, class, base_fare, price_per_km FROM fares WHERE route_id = ANY($1)`, [routeIds]);
}

function shapeTrip(t: TripRow, stops: any[], fares: any[]) {
  const routeStops = stops.filter((s) => s.route_id === t.route_id);
  const last = routeStops[routeStops.length - 1];
  return {
    id: t.id,
    status: t.status,
    delayMinutes: t.delay_minutes,
    cancelReason: t.cancel_reason,
    departureAt: t.departure_at,
    arrivalAt: last ? addMinutes(t.departure_at, last.minutes_from_origin) : t.departure_at,
    route: { id: t.route_id, code: t.route_code, name: t.route_name },
    train: { id: t.train_id, code: t.train_code, name: t.train_name },
    stops: routeStops.map((s) => ({
      seq: s.seq,
      station: { id: s.id, code: s.code, name: s.name, city: s.city, lat: s.lat, lng: s.lng },
      minutesFromOrigin: s.minutes_from_origin,
      kmFromOrigin: Number(s.km_from_origin),
      scheduledArrival: addMinutes(t.departure_at, s.minutes_from_origin),
      scheduledDeparture: addMinutes(t.departure_at, s.minutes_from_origin + (s.seq === 1 ? 0 : s.dwell_minutes)),
    })),
    fares: fares
      .filter((f) => f.route_id === t.route_id)
      .map((f) => ({ class: f.class, baseFare: Number(f.base_fare), pricePerKm: Number(f.price_per_km) })),
  };
}

export type TripDetail = ReturnType<typeof shapeTrip>;

export async function getTrip(id: string, c?: Db): Promise<TripDetail> {
  const t = await queryOne<TripRow>(`${TRIP_SELECT} WHERE t.id = $1`, [id], c);
  if (!t) throw notFound('Trip');
  const [stops, fares] = await Promise.all([stopsFor([t.route_id]), faresFor([t.route_id])]);
  return shapeTrip(t, stops, fares);
}

/** Trips whose origin departure falls in [from, to). */
export async function listTripsBetween(from: Date, to: Date) {
  const rows = await query<TripRow>(`${TRIP_SELECT} WHERE t.departure_at >= $1 AND t.departure_at < $2 ORDER BY t.departure_at`, [
    from,
    to,
  ]);
  const routeIds = [...new Set(rows.map((r) => r.route_id))];
  const [stops, fares] = await Promise.all([stopsFor(routeIds), faresFor(routeIds)]);
  return rows.map((r) => shapeTrip(r, stops, fares));
}

export function priceFor(trip: TripDetail, seatClass: string, fromCode: string, toCode: string) {
  const from = trip.stops.find((s) => s.station.code === fromCode);
  const to = trip.stops.find((s) => s.station.code === toCode);
  if (!from || !to || from.seq >= to.seq) throw badRequest('INVALID_SEGMENT', `This train does not run from ${fromCode} to ${toCode}`);
  const fare = trip.fares.find((f) => f.class === seatClass);
  if (!fare) throw badRequest('NO_FARE', `No ${seatClass} fare on this route`);
  return { from, to, price: money(fare.baseFare + fare.pricePerKm * (to.kmFromOrigin - from.kmFromOrigin)) };
}

/** Passenger search: trips from one station to another on a local date. */
export async function searchTrips(fromCode: string, toCode: string, date: string) {
  const rows = await query<TripRow & { from_min: number }>(
    `${TRIP_SELECT}
     JOIN route_stops fs ON fs.route_id = r.id JOIN stations f ON f.id = fs.station_id AND f.code = $1
     JOIN route_stops ts ON ts.route_id = r.id JOIN stations s ON s.id = ts.station_id AND s.code = $2
     WHERE fs.seq < ts.seq AND r.is_active
       AND t.departure_at + make_interval(mins => fs.minutes_from_origin) >= ($3::date)::timestamp AT TIME ZONE $4
       AND t.departure_at + make_interval(mins => fs.minutes_from_origin) < ($3::date + 1)::timestamp AT TIME ZONE $4
     ORDER BY t.departure_at + make_interval(mins => fs.minutes_from_origin)`,
    [fromCode.toUpperCase(), toCode.toUpperCase(), date, TIMEZONE],
  );
  const routeIds = [...new Set(rows.map((r) => r.route_id))];
  const [stops, fares, seatCounts] = await Promise.all([
    stopsFor(routeIds),
    faresFor(routeIds),
    query(`SELECT train_id, class, sum(seat_rows * seats_per_row)::int AS seats FROM coaches GROUP BY train_id, class`),
  ]);

  return rows.map((row) => {
    const trip = shapeTrip(row, stops, fares);
    const classes = trip.fares.map((f) => {
      const { from, to, price } = priceFor(trip, f.class, fromCode.toUpperCase(), toCode.toUpperCase());
      return {
        class: f.class,
        price,
        totalSeats: seatCounts.find((s) => s.train_id === row.train_id && s.class === f.class)?.seats ?? 0,
        _seg: { from, to },
      };
    });
    const seg = classes[0]?._seg;
    return {
      tripId: trip.id,
      status: trip.status,
      delayMinutes: trip.delayMinutes,
      route: trip.route,
      train: trip.train,
      from: seg ? { ...seg.from.station, departureAt: seg.from.scheduledDeparture } : undefined,
      to: seg ? { ...seg.to.station, arrivalAt: seg.to.scheduledArrival } : undefined,
      durationMinutes: seg ? seg.to.minutesFromOrigin - seg.from.minutesFromOrigin : 0,
      currency: CURRENCY,
      classes: classes.map(({ _seg, ...rest }) => rest),
    };
  });
}

export async function seatMap(tripId: string) {
  const trip = await getTrip(tripId);
  const seats = await query(
    `SELECT c.id AS coach_id, c.code AS coach_code, c.class, c.position, c.seat_rows, c.seats_per_row,
            s.id, s.label, s.seat_row, s.seat_col
     FROM coaches c JOIN seats s ON s.coach_id = c.id
     WHERE c.train_id = $1 ORDER BY c.position, s.seat_row, s.seat_col`,
    [trip.train.id],
  );
  const coaches = new Map<string, any>();
  for (const s of seats) {
    if (!coaches.has(s.coach_id)) {
      coaches.set(s.coach_id, {
        id: s.coach_id,
        code: s.coach_code,
        class: s.class,
        position: s.position,
        rows: s.seat_rows,
        seatsPerRow: s.seats_per_row,
        seats: [],
      });
    }
    coaches.get(s.coach_id).seats.push({ id: s.id, label: s.label, row: s.seat_row, col: s.seat_col });
  }
  return { tripId, train: trip.train, coaches: [...coaches.values()] };
}

/** Prices a set of seats for a segment. Called by booking-service; catalog owns pricing. */
export async function quote(tripId: string, fromCode: string, toCode: string, seatIds: string[]) {
  const trip = await getTrip(tripId);
  if (trip.status !== 'SCHEDULED') throw badRequest('TRIP_NOT_BOOKABLE', 'This trip has been cancelled');
  const seats = await query(
    `SELECT s.id, s.label, c.code AS coach, c.class FROM seats s JOIN coaches c ON c.id = s.coach_id
     WHERE c.train_id = $1 AND s.id = ANY($2)`,
    [trip.train.id, seatIds],
  );
  if (seats.length !== new Set(seatIds).size) throw badRequest('INVALID_SEATS', 'One or more seats are not on this train');
  const items = seats.map((s) => {
    const { price } = priceFor(trip, s.class, fromCode, toCode);
    return { seatId: s.id, label: `${s.coach}-${s.label}`, coach: s.coach, class: s.class, price };
  });
  const { from, to } = priceFor(trip, items[0].class, fromCode, toCode);
  if (from.scheduledDeparture.getTime() < Date.now()) throw badRequest('TRIP_DEPARTED', 'This train has already left that station');
  return {
    tripId,
    trainName: trip.train.name,
    routeName: trip.route.name,
    from: { code: from.station.code, name: from.station.name, departureAt: from.scheduledDeparture },
    to: { code: to.station.code, name: to.station.name, arrivalAt: to.scheduledArrival },
    currency: CURRENCY,
    items,
    total: money(items.reduce((sum, i) => sum + i.price, 0)),
  };
}
