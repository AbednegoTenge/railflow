import { randomUUID } from 'node:crypto';
import amqp, { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { context, propagation } from '@opentelemetry/api';
import type { PoolClient } from 'pg';
import { env, envInt, serviceName } from './config';
import { db, tx } from './db';
import { registerReadinessCheck } from './health';
import { logger } from './logger';
import { eventsConsumed, eventsPublished, outboxPending } from './metrics';

export const EXCHANGE = 'rail.events';
const DLX = 'rail.events.dlx';
const MAX_RETRIES = 5;

export interface EventEnvelope<T = any> {
  id: string;
  type: string;
  occurredAt: string;
  source: string;
  traceparent?: string;
  data: T;
}

export type EventHandler = (event: EventEnvelope, client: PoolClient) => Promise<void>;

interface Subscription {
  queue: string;
  routingKeys: string[];
  handler: EventHandler;
}

let connection: ChannelModel | undefined;
let channel: ConfirmChannel | undefined;
let connecting: Promise<void> | undefined;
let stopped = false;
let relayTimer: NodeJS.Timeout | undefined;
const subscriptions: Subscription[] = [];
const consumerTags: string[] = [];

/**
 * Writes an event to the outbox inside the caller's transaction.
 * The relay publishes it after commit, so events are never lost or sent for rolled-back changes.
 */
export async function enqueueEvent(client: PoolClient, type: string, data: unknown): Promise<string> {
  const id = randomUUID();
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  const envelope: EventEnvelope = {
    id,
    type,
    occurredAt: new Date().toISOString(),
    source: serviceName,
    traceparent: carrier.traceparent,
    data,
  };
  await client.query('INSERT INTO outbox (id, type, payload) VALUES ($1, $2, $3)', [id, type, envelope]);
  return id;
}

/** Registers a consumer. Call before startEvents(). */
export function subscribe(queue: string, routingKeys: string[], handler: EventHandler): void {
  subscriptions.push({ queue, routingKeys, handler });
}

export async function startEvents(options: { relay: boolean }): Promise<void> {
  registerReadinessCheck('rabbitmq', async () => {
    if (!channel) throw new Error('not connected');
  });
  await connect();
  if (options.relay) scheduleRelay();
}

async function connect(): Promise<void> {
  if (connecting) return connecting;
  connecting = (async () => {
    let attempt = 0;
    while (!stopped) {
      try {
        connection = await amqp.connect(env('RABBITMQ_URL'));
        connection.on('error', (err) => logger.warn({ err }, 'rabbitmq connection error'));
        connection.on('close', () => {
          channel = undefined;
          connection = undefined;
          if (!stopped) {
            logger.warn('rabbitmq connection closed, reconnecting');
            setTimeout(() => void connect(), 1000);
          }
        });
        channel = await connection.createConfirmChannel();
        channel.on('error', (err) => logger.warn({ err }, 'rabbitmq channel error'));
        await setupTopology(channel);
        logger.info('connected to rabbitmq');
        return;
      } catch (err) {
        attempt++;
        const delay = Math.min(30_000, 500 * 2 ** attempt);
        logger.warn({ err: (err as Error).message, delayMs: delay }, 'rabbitmq unavailable, retrying');
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  })().finally(() => {
    connecting = undefined;
  });
  return connecting;
}

async function setupTopology(ch: ConfirmChannel): Promise<void> {
  await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
  await ch.assertExchange(DLX, 'direct', { durable: true });
  await ch.prefetch(envInt('EVENT_PREFETCH', 10));
  consumerTags.length = 0;

  for (const sub of subscriptions) {
    await ch.assertQueue(`${sub.queue}.dlq`, { durable: true });
    await ch.bindQueue(`${sub.queue}.dlq`, DLX, sub.queue);
    await ch.assertQueue(sub.queue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': DLX, 'x-dead-letter-routing-key': sub.queue },
    });
    for (const key of sub.routingKeys) await ch.bindQueue(sub.queue, EXCHANGE, key);
    const { consumerTag } = await ch.consume(sub.queue, (msg) => void handleMessage(ch, sub, msg));
    consumerTags.push(consumerTag);
  }
}

async function handleMessage(ch: ConfirmChannel, sub: Subscription, msg: ConsumeMessage | null): Promise<void> {
  if (!msg) return;
  let event: EventEnvelope;
  try {
    event = JSON.parse(msg.content.toString());
  } catch {
    logger.error({ queue: sub.queue }, 'dropping malformed message');
    ch.nack(msg, false, false);
    return;
  }

  const parentCtx = propagation.extract(context.active(), { traceparent: event.traceparent ?? '' });
  await context.with(parentCtx, async () => {
    try {
      await tx(async (client) => {
        const inserted = await client.query('INSERT INTO processed_events (event_id, consumer) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
          event.id,
          sub.queue,
        ]);
        if (inserted.rowCount === 0) return; // already handled: idempotent consumer
        await sub.handler(event, client);
      });
      ch.ack(msg);
      eventsConsumed.inc({ type: event.type, queue: sub.queue, result: 'ok' });
    } catch (err) {
      const retries = Number(msg.properties.headers?.['x-retries'] ?? 0);
      logger.error({ err, eventId: event.id, type: event.type, retries }, 'event handler failed');
      if (retries < MAX_RETRIES) {
        setTimeout(
          () => {
            try {
              ch.sendToQueue(sub.queue, msg.content, {
                persistent: true,
                contentType: 'application/json',
                headers: { ...msg.properties.headers, 'x-retries': retries + 1 },
              });
              ch.ack(msg);
            } catch {
              ch.nack(msg, false, true);
            }
          },
          1000 * 2 ** retries,
        );
        eventsConsumed.inc({ type: event.type, queue: sub.queue, result: 'retry' });
      } else {
        ch.nack(msg, false, false); // goes to the dead-letter queue
        eventsConsumed.inc({ type: event.type, queue: sub.queue, result: 'dead_lettered' });
      }
    }
  });
}

function scheduleRelay(): void {
  const interval = envInt('OUTBOX_POLL_MS', 500);
  const loop = async () => {
    try {
      await relayOnce();
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'outbox relay failed');
    }
    if (!stopped) relayTimer = setTimeout(loop, interval);
  };
  relayTimer = setTimeout(loop, interval);
}

/** Publishes pending outbox rows. FOR UPDATE SKIP LOCKED lets several replicas relay safely. */
async function relayOnce(): Promise<void> {
  const ch = channel;
  if (!ch) return;
  await tx(async (client) => {
    const { rows } = await client.query<{ id: string; type: string; payload: EventEnvelope }>(
      `SELECT id, type, payload FROM outbox WHERE published_at IS NULL
       ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED`,
    );
    if (rows.length === 0) return;
    for (const row of rows) {
      ch.publish(EXCHANGE, row.type, Buffer.from(JSON.stringify(row.payload)), {
        persistent: true,
        contentType: 'application/json',
        messageId: row.id,
        type: row.type,
      });
    }
    await ch.waitForConfirms();
    await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [rows.map((r) => r.id)]);
    for (const row of rows) eventsPublished.inc({ type: row.type });
  });
  const pending = await db().query<{ count: string }>('SELECT count(*) FROM outbox WHERE published_at IS NULL');
  outboxPending.set(Number(pending.rows[0].count));
}

export async function stopEvents(): Promise<void> {
  stopped = true;
  if (relayTimer) clearTimeout(relayTimer);
  try {
    if (channel) for (const tag of consumerTags) await channel.cancel(tag);
    await channel?.close();
    await connection?.close();
  } catch {
    // already closed
  }
}
