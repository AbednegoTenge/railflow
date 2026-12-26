import Redis from 'ioredis';
import { env } from './platform/config';
import { registerReadinessCheck } from './platform/health';
import { logger } from './platform/logger';

export const redis = new Redis(env('REDIS_URL', 'redis://localhost:6379'), {
  maxRetriesPerRequest: 2,
  lazyConnect: false,
});
redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
registerReadinessCheck('redis', async () => {
  if ((await redis.ping()) !== 'PONG') throw new Error('no PONG');
});
