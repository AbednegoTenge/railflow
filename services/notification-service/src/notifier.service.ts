import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { env, envInt } from './platform/config';
import { db, queryOne } from './platform/db';
import type { EventEnvelope } from './platform/events';
import { registerReadinessCheck } from './platform/health';
import { internalRequest } from './platform/internal-client';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';
import * as t from './templates';

const BOOKING_URL = env('BOOKING_SERVICE_URL', 'http://localhost:3003');
const FROM = process.env.MAIL_FROM ?? 'RailFlow <no-reply@railflow.dev>';
const emailsSent = counter('notifications_sent_total', 'Emails sent by template and result', ['template', 'result']);

const transport = nodemailer.createTransport({
  host: env('SMTP_HOST', 'localhost'),
  port: envInt('SMTP_PORT', 1025),
  secure: process.env.SMTP_SECURE === 'true',
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  pool: true,
  maxConnections: envInt('SMTP_MAX_CONNECTIONS', 5),
});

registerReadinessCheck('smtp', async () => {
  await transport.verify();
});

@Injectable()
export class NotifierService {
  /** Sends once per (event, recipient), even if the event is redelivered after a partial failure. */
  private async send(event: EventEnvelope, to: string | undefined | null, template: string, email: t.Email) {
    if (!to) {
      emailsSent.inc({ template, result: 'skipped' });
      return;
    }
    const already = await queryOne(`SELECT 1 FROM notifications WHERE event_id = $1 AND recipient = $2 AND status = 'SENT'`, [
      event.id,
      to,
    ]);
    if (already) return;
    try {
      await transport.sendMail({ from: FROM, to, subject: email.subject, html: email.html, text: email.text });
      await db().query(
        `INSERT INTO notifications (event_id, event_type, recipient, subject, status) VALUES ($1, $2, $3, $4, 'SENT')
         ON CONFLICT (event_id, recipient) DO UPDATE SET status = 'SENT', error = NULL`,
        [event.id, event.type, to, email.subject],
      );
      emailsSent.inc({ template, result: 'sent' });
      logger.info({ template, eventId: event.id }, 'email sent');
    } catch (err) {
      emailsSent.inc({ template, result: 'failed' });
      await db().query(
        `INSERT INTO notifications (event_id, event_type, recipient, subject, status, error) VALUES ($1, $2, $3, $4, 'FAILED', $5)
         ON CONFLICT (event_id, recipient) DO UPDATE SET status = 'FAILED', error = $5`,
        [event.id, event.type, to, email.subject, (err as Error).message],
      );
      throw err; // let the consumer retry, then dead-letter
    }
  }

  async handle(event: EventEnvelope) {
    const d = event.data;
    switch (event.type) {
      case 'user.registered':
        if (d.role === 'PASSENGER') await this.send(event, d.email, 'welcome', t.welcome(d));
        return;
      case 'ticket.issued':
        return this.send(event, d.userEmail, 'tickets_issued', t.ticketsIssued(d));
      case 'payment.failed':
        return this.send(event, d.userEmail, 'payment_failed', t.paymentFailed(d));
      case 'booking.expired':
        return this.send(event, d.userEmail, 'booking_expired', t.bookingExpired(d));
      case 'booking.cancelled':
        return this.send(event, d.userEmail, 'booking_cancelled', t.bookingCancelled(d));
      case 'payment.refunded': {
        const booking = await internalRequest<any>(BOOKING_URL, `/api/v1/internal/bookings/${d.bookingId}`);
        return this.send(event, booking.userEmail, 'refunded', t.refunded(d, booking));
      }
      case 'trip.delayed': {
        const passengers = await internalRequest<any[]>(BOOKING_URL, `/api/v1/internal/trips/${d.tripId}/passengers`);
        for (const pax of passengers.filter((x) => x.status === 'CONFIRMED')) {
          await this.send(event, pax.email, 'trip_delayed', t.tripDelayed(d, pax));
        }
        return;
      }
      default:
        logger.debug({ type: event.type }, 'ignoring event');
    }
  }

  close() {
    transport.close();
  }
}
