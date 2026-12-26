import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { CurrentUserInfo } from './platform/auth';
import { env } from './platform/config';
import { Db, query, queryOne, tx } from './platform/db';
import { AppError, badRequest, conflict, notFound } from './platform/errors';
import { EventEnvelope, enqueueEvent } from './platform/events';
import { internalRequest } from './platform/internal-client';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';
import { ChargeRequest, charge, refund } from './mock-provider';

const BOOKING_URL = env('BOOKING_SERVICE_URL', 'http://localhost:3003');
const paymentsTotal = counter('payments_total', 'Payment attempts by result', ['method', 'result']);
const refundsTotal = counter('refunds_total', 'Refunds issued');

export interface PayInput {
  bookingId: string;
  method: 'CARD' | 'MOBILE_MONEY';
  card?: { number: string; expiry: string; cvc: string; name: string };
  mobileMoney?: { phone: string; network: 'MTN' | 'TELECEL' | 'AIRTELTIGO' };
}

function shape(p: any) {
  return {
    id: p.id,
    bookingId: p.booking_id,
    userId: p.user_id,
    amount: Number(p.amount),
    currency: p.currency,
    method: p.method,
    status: p.status,
    providerRef: p.provider_ref,
    failureReason: p.failure_reason,
    payerHint: p.payer_hint,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

@Injectable()
export class PaymentsService {
  async pay(user: CurrentUserInfo, idempotencyKey: string, input: PayInput) {
    const existing = await queryOne('SELECT * FROM payments WHERE user_id = $1 AND idempotency_key = $2', [user.id, idempotencyKey]);
    if (existing) return shape(existing); // safe retry of the same request

    const booking = await internalRequest<any>(BOOKING_URL, `/api/v1/internal/bookings/${input.bookingId}`);
    if (booking.userId !== user.id) throw notFound('Booking');
    if (booking.status !== 'PENDING_PAYMENT') throw badRequest('NOT_PAYABLE', `This booking is ${booking.status.toLowerCase()}`);
    if (new Date(booking.expiresAt).getTime() < Date.now()) throw badRequest('BOOKING_EXPIRED', 'This booking has expired');

    const request: ChargeRequest =
      input.method === 'CARD'
        ? { method: 'CARD', amount: booking.totalAmount, currency: booking.currency, cardNumber: input.card!.number }
        : { method: 'MOBILE_MONEY', amount: booking.totalAmount, currency: booking.currency, phone: input.mobileMoney!.phone };
    const payerHint =
      input.method === 'CARD'
        ? `Card ending ${input.card!.number.replace(/\D/g, '').slice(-4)}`
        : `${input.mobileMoney!.network} ${input.mobileMoney!.phone.replace(/\D/g, '').slice(-4).padStart(8, '•')}`;

    let payment: any;
    try {
      payment = await queryOne(
        `INSERT INTO payments (booking_id, user_id, amount, currency, method, status, payer_hint, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7) RETURNING *`,
        [booking.id, user.id, booking.totalAmount, booking.currency, input.method, payerHint, idempotencyKey],
      );
    } catch (err: any) {
      if (err.code === '23505') throw conflict('DUPLICATE_PAYMENT', 'A payment with this key is already in progress');
      throw err;
    }

    let result: Awaited<ReturnType<typeof charge>>;
    try {
      result = await charge(request);
    } catch (err) {
      result = { ok: false as const, reason: (err as Error).message };
    }

    const updated = await tx(async (c) => {
      if (result.ok) {
        try {
          const row = await queryOne(
            `UPDATE payments SET status = 'SUCCEEDED', provider_ref = $2, updated_at = now() WHERE id = $1 RETURNING *`,
            [payment.id, result.providerRef],
            c,
          );
          await enqueueEvent(c, 'payment.succeeded', {
            paymentId: row.id,
            bookingId: row.booking_id,
            userId: row.user_id,
            amount: Number(row.amount),
            currency: row.currency,
            method: row.method,
          });
          return row;
        } catch (err: any) {
          if (err.code === '23505') throw conflict('ALREADY_PAID', 'This booking has already been paid');
          throw err;
        }
      }
      const row = await queryOne(
        `UPDATE payments SET status = 'FAILED', failure_reason = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [payment.id, result.reason],
        c,
      );
      await enqueueEvent(c, 'payment.failed', {
        paymentId: row.id,
        bookingId: row.booking_id,
        userId: row.user_id,
        reason: result.reason,
        userEmail: booking.userEmail,
        userName: booking.userName,
        reference: booking.reference,
      });
      return row;
    });

    paymentsTotal.inc({ method: input.method, result: result.ok ? 'succeeded' : 'failed' });
    if (!result.ok) {
      throw new AppError(402, 'PAYMENT_FAILED', result.reason, { payment: shape(updated) });
    }
    return shape(updated);
  }

  async list(user: CurrentUserInfo, bookingId?: string) {
    const rows = await query(
      `SELECT * FROM payments WHERE ($1::uuid IS NULL OR user_id = $1) AND ($2::uuid IS NULL OR booking_id = $2)
       ORDER BY created_at DESC LIMIT 100`,
      [user.role === 'ADMIN' ? null : user.id, bookingId ?? null],
    );
    return rows.map(shape);
  }

  async get(user: CurrentUserInfo, id: string) {
    const p = await queryOne('SELECT * FROM payments WHERE id = $1', [id]);
    if (!p || (user.role !== 'ADMIN' && p.user_id !== user.id)) throw notFound('Payment');
    return shape(p);
  }

  /** Refunds the successful payment for a booking, if there is one. Idempotent. */
  async refundBooking(c: PoolClient, bookingId: string, reason: string, extra: Record<string, unknown> = {}) {
    const p = await queryOne(`SELECT * FROM payments WHERE booking_id = $1 AND status = 'SUCCEEDED' FOR UPDATE`, [bookingId], c);
    if (!p) return logger.info({ bookingId }, 'nothing to refund');
    const providerRef = await refund(p.provider_ref, Number(p.amount));
    await c.query(`INSERT INTO refunds (payment_id, amount, reason, provider_ref) VALUES ($1, $2, $3, $4)`, [
      p.id,
      p.amount,
      reason,
      providerRef,
    ]);
    await c.query(`UPDATE payments SET status = 'REFUNDED', updated_at = now() WHERE id = $1`, [p.id]);
    await enqueueEvent(c, 'payment.refunded', {
      paymentId: p.id,
      bookingId,
      userId: p.user_id,
      amount: Number(p.amount),
      currency: p.currency,
      reason,
      ...extra,
    });
    refundsTotal.inc();
  }

  async onBookingCancelled(event: EventEnvelope, c: PoolClient) {
    if (!event.data.refund) return;
    await this.refundBooking(c, event.data.id, event.data.cancelReason ?? 'Booking cancelled', {
      userEmail: event.data.userEmail,
      userName: event.data.userName,
      reference: event.data.reference,
    });
  }

  async onRefundRequested(event: EventEnvelope, c: PoolClient) {
    await this.refundBooking(c, event.data.bookingId, event.data.reason);
  }

  async stats(from: string, to: string, db?: Db) {
    return query(
      `SELECT method, status, count(*)::int AS payments, COALESCE(sum(amount), 0)::float AS amount
       FROM payments WHERE created_at >= $1 AND created_at < $2 GROUP BY method, status ORDER BY method, status`,
      [from, to],
      db,
    );
  }
}
