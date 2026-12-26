import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, CurrentUserInfo, Roles } from './platform/auth';
import { query } from './platform/db';
import { notFound } from './platform/errors';
import { BookingsService, loadBooking } from './bookings.service';
import { bookedSeatIds, createHold, getHold, heldSeatIds, releaseHold } from './holds';

const HoldSchema = z.object({ tripId: z.uuid(), seatIds: z.array(z.uuid()).min(1).max(8) });
const BookingSchema = z.object({
  holdId: z.uuid(),
  fromStation: z.string().trim().min(2).max(12),
  toStation: z.string().trim().min(2).max(12),
  passengers: z
    .array(z.object({ seatId: z.uuid(), name: z.string().trim().min(2).max(120) }))
    .min(1)
    .max(8),
});
const CancelSchema = z.object({ reason: z.string().trim().max(300).optional() }).optional();
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

@Controller()
export class AvailabilityController {
  @Get('trips/:tripId/availability')
  async availability(@Param('tripId') tripId: string) {
    const [booked, held] = await Promise.all([bookedSeatIds(tripId), heldSeatIds(tripId)]);
    return { tripId, booked, held };
  }
}

@Controller('holds')
@Roles('PASSENGER', 'ADMIN')
export class HoldsController {
  @Post()
  create(@Body() body: unknown, @CurrentUser() user: CurrentUserInfo) {
    const { tripId, seatIds } = HoldSchema.parse(body);
    return createHold(user.id, tripId, seatIds);
  }

  @Delete(':id')
  @HttpCode(204)
  async release(@Param('id') id: string, @CurrentUser() user: CurrentUserInfo) {
    await releaseHold(await getHold(id, user.id));
  }
}

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @Roles('PASSENGER', 'ADMIN')
  create(@Body() body: unknown, @CurrentUser() user: CurrentUserInfo) {
    return this.bookings.create(user, BookingSchema.parse(body));
  }

  @Get()
  list(
    @CurrentUser() user: CurrentUserInfo,
    @Query('tripId') tripId?: string,
    @Query('status') status?: string,
    @Query('limit') limit = '20',
    @Query('offset') offset = '0',
  ) {
    return this.bookings.list(user, {
      tripId: tripId ? z.uuid().parse(tripId) : undefined,
      status,
      limit: Math.min(Number(limit) || 20, 100),
      offset: Number(offset) || 0,
    });
  }

  @Get('stats')
  @Roles('ADMIN')
  stats(@Query('from') from?: string, @Query('to') to?: string) {
    const end = to ? DateStr.parse(to) : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const start = from ? DateStr.parse(from) : new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    return this.bookings.stats(start, end);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: CurrentUserInfo) {
    return this.bookings.get(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: CurrentUserInfo) {
    return this.bookings.cancel(user, id, CancelSchema.parse(body)?.reason);
  }
}

/** Service-to-service endpoints. Not routed by the gateway. */
@Controller('internal')
export class InternalBookingsController {
  @Get('bookings/:id')
  async get(@Param('id') id: string) {
    const booking = await loadBooking(id);
    if (!booking) throw notFound('Booking');
    return booking;
  }

  /** Passengers with active bookings on a trip, used to notify them about delays and cancellations. */
  @Get('trips/:tripId/passengers')
  passengers(@Param('tripId') tripId: string) {
    return query(
      `SELECT id AS "bookingId", reference, user_id AS "userId", user_email AS "email", user_name AS "name", status
       FROM bookings WHERE trip_id = $1 AND status IN ('CONFIRMED', 'CANCELLED')`,
      [tripId],
    );
  }
}
