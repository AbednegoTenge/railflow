import { randomUUID } from 'node:crypto';
import { envInt } from './platform/config';
import { query } from './platform/db';
import { AppError, conflict, notFound } from './platform/errors';
import { counter } from './platform/metrics';
import { redis } from './redis';

export const HOLD_SECONDS = envInt('SEAT_HOLD_SECONDS', 600);
const holdsCreated = counter('seat_holds_total', 'Seat hold attempts', ['result']);

const seatKey = (tripId: string, seatId: string) => `hold:${tripId}:${seatId}`;
const tripKey = (tripId: string) => `holds:${tripId}`;
const holdKey = (holdId: string) => `holdinfo:${holdId}`;

/**
 * Atomically holds every seat or none.
 * KEYS: seat keys..., then trip zset, then hold info key. ARGV: holdId, ttl, expiresAtMs, info JSON, seatIds...
 */
const ACQUIRE = `
local n = #KEYS - 2
for i = 1, n do
  local owner = redis.call('GET', KEYS[i])
  if owner and owner ~= ARGV[1] then return i end
end
for i = 1, n do
  redis.call('SET', KEYS[i], ARGV[1], 'EX', ARGV[2])
  redis.call('ZADD', KEYS[n + 1], ARGV[3], ARGV[4 + i])
end
redis.call('SET', KEYS[n + 2], ARGV[4], 'EX', ARGV[2])
return 0`;

/** Releases only the seats still owned by this hold. */
const RELEASE = `
local n = #KEYS - 2
for i = 1, n do
  if redis.call('GET', KEYS[i]) == ARGV[1] then
    redis.call('DEL', KEYS[i])
    redis.call('ZREM', KEYS[n + 1], ARGV[1 + i])
  end
end
redis.call('DEL', KEYS[n + 2])
return 0`;

export interface HoldInfo {
  holdId: string;
  userId: string;
  tripId: string;
  seatIds: string[];
  expiresAt: string;
}

export async function bookedSeatIds(tripId: string): Promise<string[]> {
  const rows = await query<{ seat_id: string }>('SELECT seat_id FROM booking_seats WHERE trip_id = $1 AND active', [tripId]);
  return rows.map((r) => r.seat_id);
}

export async function heldSeatIds(tripId: string): Promise<string[]> {
  await redis.zremrangebyscore(tripKey(tripId), 0, Date.now());
  return redis.zrange(tripKey(tripId), 0, -1);
}

export async function createHold(userId: string, tripId: string, seatIds: string[]): Promise<HoldInfo> {
  const unique = [...new Set(seatIds)];
  const booked = new Set(await bookedSeatIds(tripId));
  if (unique.some((s) => booked.has(s))) {
    holdsCreated.inc({ result: 'taken' });
    throw conflict('SEAT_TAKEN', 'One or more of these seats has already been booked');
  }

  const holdId = randomUUID();
  const expiresAtMs = Date.now() + HOLD_SECONDS * 1000;
  const info: HoldInfo = { holdId, userId, tripId, seatIds: unique, expiresAt: new Date(expiresAtMs).toISOString() };
  const keys = [...unique.map((s) => seatKey(tripId, s)), tripKey(tripId), holdKey(holdId)];
  const result = (await redis.eval(
    ACQUIRE,
    keys.length,
    ...keys,
    holdId,
    HOLD_SECONDS,
    expiresAtMs,
    JSON.stringify(info),
    ...unique,
  )) as number;

  if (result !== 0) {
    holdsCreated.inc({ result: 'taken' });
    throw conflict('SEAT_HELD', 'Someone else is selecting one of these seats right now. Please choose another.');
  }
  holdsCreated.inc({ result: 'ok' });
  return info;
}

export async function getHold(holdId: string, userId: string): Promise<HoldInfo> {
  const raw = await redis.get(holdKey(holdId));
  if (!raw) throw new AppError(410, 'HOLD_EXPIRED', 'Your seat selection expired. Please choose your seats again.');
  const info = JSON.parse(raw) as HoldInfo;
  if (info.userId !== userId) throw notFound('Hold');
  return info;
}

export async function releaseHold(info: HoldInfo): Promise<void> {
  const keys = [...info.seatIds.map((s) => seatKey(info.tripId, s)), tripKey(info.tripId), holdKey(info.holdId)];
  await redis.eval(RELEASE, keys.length, ...keys, info.holdId, ...info.seatIds);
}
