import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import QRCode from 'qrcode';
import type { CurrentUserInfo } from './platform/auth';
import { query, queryOne, tx } from './platform/db';
import { notFound } from './platform/errors';
import { internalRequest } from './platform/internal-client';
import { envInt } from './platform/config';
import { EventEnvelope, enqueueEvent } from './platform/events';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';
import { isQrPayload, signQr, verifyQr } from './signing';

const issued = counter('tickets_issued_total', 'Tickets issued');
const validationsTotal = counter('ticket_validations_total', 'Ticket scans by result', ['result']);

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => `TK-${[...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;

export type ValidationResult = 'VALID' | 'ALREADY_USED' | 'WRONG_TRIP' | 'CANCELLED' | 'NOT_FOUND' | 'INVALID_SIGNATURE' | 'TRAIN_DEPARTED';

const TRACKING_URL = process.env.TRACKING_SERVICE_URL ?? 'http://localhost:3007';
/** Used only when live tracking has nothing for the trip: boarding closes this long after the scheduled departure. */
const FALLBACK_CLOSE_MIN = envInt('BOARDING_FALLBACK_CLOSE_MINUTES', 60);

/**
 * Has the train already left this passenger's boarding station?
 * Live tracking decides when it can; otherwise fall back to the timetable with a generous margin,
 * so a late train is not blocked just because tracking is down.
 */
async function trainHasLeft(tripId: string, boardingStation: string, departureAt: Date): Promise<boolean> {
  try {
    const state = await internalRequest<{ departedStops?: string[] }>(
      TRACKING_URL,
      `/api/v1/tracking/trips/${encodeURIComponent(tripId)}`,
      { timeoutMs: 1500, retries: 0 },
    );
    if (Array.isArray(state?.departedStops)) return state.departedStops.includes(boardingStation);
  } catch (err) {
    logger.debug({ err, tripId }, 'no live state for boarding check, using timetable');
  }
  return Date.now() > new Date(departureAt).getTime() + FALLBACK_CLOSE_MIN * 60_000;
}

function shape(t: any) {
  return {
    id: t.id,
    code: t.code,
    bookingId: t.booking_id,
    bookingReference: t.booking_reference,
    userId: t.user_id,
    tripId: t.trip_id,
    seatId: t.seat_id,
    seatLabel: t.seat_label,
    seatClass: t.seat_class,
    passengerName: t.passenger_name,
    routeName: t.route_name,
    trainName: t.train_name,
    from: { code: t.from_station, name: t.from_name, departureAt: t.departure_at },
    to: { code: t.to_station, name: t.to_name, arrivalAt: t.arrival_at },
    status: t.status,
    usedAt: t.used_at,
    createdAt: t.created_at,
  };
}

async function withQr(t: any) {
  return { ...shape(t), qrPayload: t.qr_payload, qrDataUrl: await QRCode.toDataURL(t.qr_payload, { margin: 1, width: 320 }) };
}

@Injectable()
export class TicketsService {
  async list(user: CurrentUserInfo, bookingId?: string) {
    const rows = await query(
      `SELECT * FROM tickets WHERE ($1::uuid IS NULL OR user_id = $1) AND ($2::uuid IS NULL OR booking_id = $2)
       ORDER BY departure_at DESC, seat_label LIMIT 200`,
      [user.role === 'PASSENGER' ? user.id : null, bookingId ?? null],
    );
    return Promise.all(rows.map(withQr));
  }

  async get(user: CurrentUserInfo, id: string) {
    const t = await queryOne('SELECT * FROM tickets WHERE id = $1', [id]);
    if (!t || (user.role === 'PASSENGER' && t.user_id !== user.id)) throw notFound('Ticket');
    return withQr(t);
  }

  /** Staff scan. Accepts either the signed QR payload or the short code typed by hand. */
  async validate(staff: CurrentUserInfo, code: string, tripId?: string) {
    const result = await tx(async (c) => {
      let ticketCode = code.trim().toUpperCase();
      if (isQrPayload(code.trim())) {
        const claims = verifyQr(code.trim());
        if (!claims) return this.record(c, staff, undefined, tripId, 'INVALID_SIGNATURE');
        ticketCode = claims.c;
      }
      const t = await queryOne('SELECT * FROM tickets WHERE code = $1 FOR UPDATE', [ticketCode], c);
      if (!t) return this.record(c, staff, undefined, tripId, 'NOT_FOUND');
      if (t.status === 'VOID') return this.record(c, staff, t, tripId, 'CANCELLED');
      if (tripId && t.trip_id !== tripId) return this.record(c, staff, t, tripId, 'WRONG_TRIP');
      if (t.status === 'USED') return this.record(c, staff, t, tripId, 'ALREADY_USED');
      if (await trainHasLeft(t.trip_id, t.from_station, t.departure_at)) {
        return this.record(c, staff, t, tripId, 'TRAIN_DEPARTED');
      }
      const used = await queryOne(`UPDATE tickets SET status = 'USED', used_at = now() WHERE id = $1 RETURNING *`, [t.id], c);
      return this.record(c, staff, used, tripId, 'VALID');
    });
    validationsTotal.inc({ result: result.result });
    return result;
  }

  private async record(c: PoolClient, staff: CurrentUserInfo, t: any, tripId: string | undefined, result: ValidationResult) {
    await c.query(`INSERT INTO validations (ticket_id, staff_id, trip_id, result) VALUES ($1, $2, $3, $4)`, [
      t?.id ?? null,
      staff.id,
      tripId ?? t?.trip_id ?? null,
      result,
    ]);
    if (t) {
      await enqueueEvent(c, 'ticket.validated', { ticketId: t.id, tripId: t.trip_id, staffId: staff.id, result });
    }
    return { result, ticket: t ? shape(t) : null };
  }

  async manifest(tripId: string) {
    const rows = await query(`SELECT * FROM tickets WHERE trip_id = $1 ORDER BY seat_label`, [tripId]);
    const tickets = rows.map(shape);
    return {
      tripId,
      total: tickets.filter((t) => t.status !== 'VOID').length,
      boarded: tickets.filter((t) => t.status === 'USED').length,
      tickets,
    };
  }

  async stats(from: string, to: string) {
    const [validations, tickets] = await Promise.all([
      query(`SELECT result, count(*)::int AS scans FROM validations WHERE created_at >= $1 AND created_at < $2 GROUP BY result`, [
        from,
        to,
      ]),
      query(`SELECT status, count(*)::int AS tickets FROM tickets WHERE created_at >= $1 AND created_at < $2 GROUP BY status`, [from, to]),
    ]);
    return { validations, tickets };
  }

  // ---------- event handlers ----------

  async onBookingConfirmed(event: EventEnvelope, c: PoolClient) {
    const b = event.data;
    const created = [];
    for (const seat of b.seats) {
      const id = (await queryOne(`SELECT gen_random_uuid() AS id`, [], c)).id;
      const code = newCode();
      const qr = signQr({ t: id, c: code, tr: b.tripId, s: seat.label, n: seat.passengerName, d: b.from.departureAt });
      const row = await queryOne(
        `INSERT INTO tickets (id, code, booking_id, booking_reference, user_id, trip_id, seat_id, seat_label, seat_class,
           passenger_name, route_name, train_name, from_station, from_name, to_station, to_name, departure_at, arrival_at, qr_payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
         ON CONFLICT (booking_id, seat_id) DO NOTHING RETURNING *`,
        [
          id,
          code,
          b.id,
          b.reference,
          b.userId,
          b.tripId,
          seat.seatId,
          seat.label,
          seat.class,
          seat.passengerName,
          b.routeName,
          b.trainName,
          b.from.code,
          b.from.name,
          b.to.code,
          b.to.name,
          b.from.departureAt,
          b.to.arrivalAt,
          qr,
        ],
        c,
      );
      if (row) created.push(shape(row));
    }
    if (created.length > 0) {
      await enqueueEvent(c, 'ticket.issued', {
        bookingId: b.id,
        reference: b.reference,
        userId: b.userId,
        userEmail: b.userEmail,
        userName: b.userName,
        routeName: b.routeName,
        trainName: b.trainName,
        from: b.from,
        to: b.to,
        totalAmount: b.totalAmount,
        currency: b.currency,
        tickets: created.map((t) => ({
          id: t.id,
          code: t.code,
          seatLabel: t.seatLabel,
          seatClass: t.seatClass,
          passengerName: t.passengerName,
        })),
      });
      issued.inc(created.length);
    }
    logger.info({ bookingId: b.id, tickets: created.length }, 'issued tickets');
  }

  async onBookingCancelled(event: EventEnvelope, c: PoolClient) {
    const res = await c.query(`UPDATE tickets SET status = 'VOID' WHERE booking_id = $1 AND status = 'VALID'`, [event.data.id]);
    logger.info({ bookingId: event.data.id, voided: res.rowCount }, 'voided tickets');
  }
}
