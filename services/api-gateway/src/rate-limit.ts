import Redis from 'ioredis';
import { envInt } from './platform/config';
import { registerReadinessCheck } from './platform/health';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';

const redisUrl = process.env.REDIS_URL;
const redis = redisUrl ? new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false }) : undefined;
redis?.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
if (redis) {
  registerReadinessCheck('redis', async () => {
    if ((await redis.ping()) !== 'PONG') throw new Error('no PONG');
  });
}

const GENERAL_LIMIT = envInt('RATE_LIMIT_PER_MINUTE', 300);
const AUTH_LIMIT = envInt('AUTH_RATE_LIMIT_PER_MINUTE', 20);
const limited = counter('gateway_rate_limited_total', 'Requests rejected by the rate limiter', ['bucket']);

/**
 * Fixed one-minute window per client IP, shared across gateway replicas through Redis.
 * Fails open if Redis is unavailable so an outage there does not take the whole API down.
 */
export async function isRateLimited(ip: string, path: string): Promise<{ limited: boolean; limit: number; remaining: number }> {
  const sensitive = /^\/api\/v1\/auth\/(login|register)$/.test(path);
  const bucket = sensitive ? 'auth' : 'general';
  const limit = sensitive ? AUTH_LIMIT : GENERAL_LIMIT;
  if (redis?.status !== 'ready') return { limited: false, limit, remaining: limit };

  const window = Math.floor(Date.now() / 60_000);
  const key = `rl:${bucket}:${ip}:${window}`;
  try {
    const [[, count]] = (await redis.multi().incr(key).expire(key, 61).exec()) as [[null, number], unknown];
    const over = count > limit;
    if (over) limited.inc({ bucket });
    return { limited: over, limit, remaining: Math.max(0, limit - count) };
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'rate limiter unavailable, allowing request');
    return { limited: false, limit, remaining: limit };
  }
}

export function closeRateLimiter() {
  redis?.disconnect();
}
