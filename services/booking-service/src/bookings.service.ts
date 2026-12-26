import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { CurrentUserInfo } from './platform/auth';
import { env, envInt } from './platform/config';
import { Db, query, queryOne, tx } from './platform/db';
import { badRequest, conflict, forbidden, notFound } from './platform/errors';
import { EventEnvelope, enqueueEvent } from './platform/events';
import { internalRequest } from './platform/internal-client';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';
import { getHold, releaseHold } from './holds';

const CATALOG_URL = env('CATALOG_SERVICE_URL', 'http://localhost:3002');
const PAYMENT_MINUTES = envInt('BOOKING_PAYMENT_MINUTES', 10);
const bookingTransitions = counter('booking_status_transitions_total', 'Booking status changes', ['status', 'reason']);

interface Quote {
  tripId: string;
  trainName: string;
  routeName: string;
  from: { code: string; name: string; departureAt: string };
  to: { code: string; name: string; arrivalAt: string };
  currency: string;
  items: { seatId: string; label: string; class: string; price: number }[];
  total: number;
}

// Unambiguous characters for booking references like RF-7KQ2MX
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newReference() {
  const bytes = randomBytes(6);
  return `RF-${[...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}

export async function loadBooking(id: string, c?: Db) {
  const b = await queryOne('SELECT * FROM bookings WHERE id = $1', [id], c);
  if (!b) return undefined;
  const seats = await query(
    'SELECT seat_id, seat_label, seat_class, passenger_name, price, active FROM booking_seats WHERE booking_id = $1 ORDER BY seat_label',
    [id],
    c,
  );
  return shape(b, seats);
}

function shape(b: any, seats: any[]) {
  return {
    id: b.id,
    reference: b.reference,
    userId: b.user_id,
    userEmail: b.user_email,
    userName: b.user_name,
    tripId: b.trip_id,
    routeName: b.route_name,
    trainName: b.train_name,
    from: { code: b.from_station, name: b.from_name, departureAt: b.departure_at },
    to: { code: b.to_station, name: b.to_name, arrivalAt: b.arrival_at },
    status: b.status,
    totalAmount: Number(b.total_amount),
    currency: b.currency,
    expiresAt: b.expires_at,
    lastPaymentError: b.last_payment_error,
    cancelReason: b.cancel_reason,
    createdAt: b.created_at,
    confirmedAt: b.confirmed_at,
    cancelledAt: b.cancelled_at,
    seats: seats.map((s) => ({
      seatId: s.seat_id,
      label: s.seat_label,
      class: s.seat_class,
      passengerName: s.passenger_name,
      price: Number(s.price),
    })),
  };
}

export type Booking = NonNullable<Awaited<ReturnType<typeof loadBooking>>>;

@Injectable()
export class BookingsService {
  async create(
    user: CurrentUserInfo,
    input: { holdId: string; fromStation: string; toStation: string; passengers: { seatId: string; name: string }[] },
  ) {
    const hold = await getHold(input.holdId, user.id);
    const seatIds = input.passengers.map((p) => p.seatId);
    if (seatIds.length !== hold.seatIds.length || !seatIds.every((s) => hold.seatIds.includes(s))) {
      throw badRequest('SEATS_MISMATCH', 'Passenger seats do not match your selected seats');
    }

    const quote = await internalRequest<Quote>(CATALOG_URL, `/api/v1/internal/trips/${hold.tripId}/quote`, {
      method: 'POST',
      body: { fromStation: input.fromStation, toStation: input.toStation, seatIds },
    });

    const id = await tx(async (c) => {
      const booking = await queryOne(
        `INSERT INTO bookings (reference, user_id, user_email, user_name, trip_id, route_name, train_name,
           from_station, from_name, to_station, to_name, departure_at, arrival_at, status, total_amount, currency, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING_PAYMENT', $14, $15,
           now() + make_interval(mins => $16))
         RETURNING id`,
        [
          newReference(),
          user.id,
          user.email ?? null,
          user.name ?? null,
          hold.tripId,
          quote.routeName,
          quote.trainName,
          quote.from.code,
          quote.from.name,
          quote.to.code,
          quote.to.name,
          quote.from.departureAt,
          quote.to.arrivalAt,
          quote.total,
          quote.currency,
          PAYMENT_MINUTES,
        ],
        c,
      );
      for (const p of input.passengers) {
        const item = quote.items.find((i) => i.seatId === p.seatId)!;
        try {
          await c.query(
            `INSERT INTO booking_seats (booking_id, trip_id, seat_id, seat_label, seat_class, passenger_name, price)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [booking.id, hold.tripId, p.seatId, item.label, item.class, p.name, item.price],
          );
        } catch (err: any) {
          if (err.code === '23505') throw conflict('SEAT_TAKEN', `Seat ${item.label} has just been booked by someone else`);
          throw err;
        }
      }
      await enqueueEvent(c, 'booking.created', {
        bookingId: booking.id,
        userId: user.id,
        tripId: hold.tripId,
        amount: quote.total,
        currency: quote.currency,
      });
      return booking.id as string;
    });

    await releaseHold(hold); // the DB row now protects the seats
    bookingTransitions.inc({ status: 'PENDING_PAYMENT', reason: 'created' });
    return loadBooking(id);
  }

  async list(user: CurrentUserInfo, filters: { tripId?: string; status?: string; limit: number; offset: number }) {
    const all = user.role === 'ADMIN' || user.role === 'STAFF';
    const rows = await query(
      `SELECT * FROM bookings
       WHERE ($1::uuid IS NULL OR user_id = $1)
         AND ($2::uuid IS NULL OR trip_id = $2)
         AND ($3::text IS NULL OR status = $3)
       ORDER BY created_at DESC LIMIT $4 OFFSET $5`,
      [all ? null : user.id, filters.tripId ?? null, filters.status ?? null, filters.limit, filters.offset],
    );
    if (rows.length === 0) return [];
    const seats = await query(
      'SELECT booking_id, seat_id, seat_label, seat_class, passenger_name, price FROM booking_seats WHERE booking_id = ANY($1)',
      [rows.map((r) => r.id)],
    );
    return rows.map((b) =>
      shape(
        b,
        seats.filter((s) => s.booking_id === b.id),
      ),
    );
  }

  async get(user: CurrentUserInfo, id: string) {
    const booking = await loadBooking(id);
    if (!booking) throw notFound('Booking');
    if (user.role === 'PASSENGER' && booking.userId !== user.id) throw notFound('Booking');
    return booking;
  }

  async cancel(user: CurrentUserInfo, id: string, reason?: string) {
    await tx(async (c) => {
      const b = await queryOne('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [id], c);
      if (!b || (user.role === 'PASSENGER' && b.user_id !== user.id)) throw notFound('Booking');
      if (user.role === 'STAFF') throw forbidden();
      if (!['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status)) {
        throw badRequest('CANNOT_CANCEL', `A ${b.status.toLowerCase()} booking cannot be cancelled`);
      }
      if (b.status === 'CONFIRMED' && new Date(b.departure_at).getTime() < Date.now()) {
        throw badRequest('ALREADY_DEPARTED', 'This train has already departed');
      }
      await this.markCancelled(c, b, reason ?? (user.role === 'ADMIN' ? 'Cancelled by admin' : 'Cancelled by passenger'));
    });
    return loadBooking(id);
  }

  /** Cancels a locked booking row, frees its seats and emits booking.cancelled (with refund flag). */
  private async markCancelled(c: PoolClient, b: any, reason: string) {
    await c.query(`UPDATE bookings SET status = 'CANCELLED', cancel_reason = $2, cancelled_at = now(), updated_at = now() WHERE id = $1`, [
      b.id,
      reason,
    ]);
    await c.query('UPDATE booking_seats SET active = false WHERE booking_id = $1', [b.id]);
    const booking = (await loadBooking(b.id, c))!;
    await enqueueEvent(c, 'booking.cancelled', { ...booking, refund: b.status === 'CONFIRMED' });
    bookingTransitions.inc({ status: 'CANCELLED', reason });
  }

  // ---------- event handlers ----------

  async onPaymentSucceeded(event: EventEnvelope, c: PoolClient) {
    const { bookingId, paymentId } = event.data;
    const b = await queryOne('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId], c);
    if (!b) return logger.warn({ bookingId }, 'payment for unknown booking');

    if (b.status !== 'PENDING_PAYMENT') {
      // Paid too late (expired or cancelled meanwhile): ask payment-service to refund.
      logger.warn({ bookingId, status: b.status }, 'payment received for booking that is no longer pending');
      await enqueueEvent(c, 'booking.refund_requested', { bookingId, paymentId, reason: `Booking was ${b.status}` });
      return;
    }
    await c.query(
      `UPDATE bookings SET status = 'CONFIRMED', confirmed_at = now(), updated_at = now(), last_payment_error = NULL WHERE id = $1`,
      [bookingId],
    );
    const booking = (await loadBooking(bookingId, c))!;
    await enqueueEvent(c, 'booking.confirmed', { ...booking, paymentId });
    bookingTransitions.inc({ status: 'CONFIRMED', reason: 'paid' });
  }

  async onPaymentFailed(event: EventEnvelope, c: PoolClient) {
    // The passenger can retry until the booking expires.
    await c.query(`UPDATE bookings SET last_payment_error = $2, updated_at = now() WHERE id = $1 AND status = 'PENDING_PAYMENT'`, [
      event.data.bookingId,
      event.data.reason ?? 'Payment failed',
    ]);
  }

  async onTripCancelled(event: EventEnvelope, c: PoolClient) {
    const rows = await query(
      `SELECT * FROM bookings WHERE trip_id = $1 AND status IN ('PENDING_PAYMENT', 'CONFIRMED') FOR UPDATE`,
      [event.data.tripId],
      c,
    );
    for (const b of rows) await this.markCancelled(c, b, `Trip cancelled: ${event.data.reason}`);
    logger.info({ tripId: event.data.tripId, bookings: rows.length }, 'cancelled bookings for cancelled trip');
  }

  /** Expires unpaid bookings. SKIP LOCKED lets several replicas run this safely. */
  async expireOverdue(): Promise<number> {
    return tx(async (c) => {
      const rows = await query(
        `SELECT id FROM bookings WHERE status = 'PENDING_PAYMENT' AND expires_at < now()
         ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED`,
        [],
        c,
      );
      for (const { id } of rows) {
        await c.query(`UPDATE bookings SET status = 'EXPIRED', updated_at = now() WHERE id = $1`, [id]);
        await c.query('UPDATE booking_seats SET active = false WHERE booking_id = $1', [id]);
        const booking = (await loadBooking(id, c))!;
        await enqueueEvent(c, 'booking.expired', booking);
        bookingTransitions.inc({ status: 'EXPIRED', reason: 'timeout' });
      }
      return rows.length;
    });
  }

  async stats(from: string, to: string) {
    const [totals, daily, topRoutes] = await Promise.all([
      query(
        `SELECT status, count(*)::int AS bookings, COALESCE(sum(total_amount), 0)::float AS amount
         FROM bookings WHERE created_at >= $1 AND created_at < $2 GROUP BY status`,
        [from, to],
      ),
      query(
        `SELECT date_trunc('day', created_at)::date AS day, count(*)::int AS bookings,
                COALESCE(sum(total_amount) FILTER (WHERE status = 'CONFIRMED'), 0)::float AS revenue
         FROM bookings WHERE created_at >= $1 AND created_at < $2 GROUP BY 1 ORDER BY 1`,
        [from, to],
      ),
      query(
        `SELECT route_name, count(*)::int AS bookings, sum(total_amount)::float AS revenue
         FROM bookings WHERE status = 'CONFIRMED' AND created_at >= $1 AND created_at < $2
         GROUP BY route_name ORDER BY revenue DESC LIMIT 10`,
        [from, to],
      ),
    ]);
    return { totals, daily, topRoutes };
  }
}
