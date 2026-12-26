import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from './logger';
import { httpRequestDuration } from './metrics';
import { requestContext } from './request-context';

const QUIET_PATHS = new Set(['/healthz', '/readyz', '/metrics']);

/** Request IDs, access logs and latency metrics for every request. */
export function httpMiddleware(req: Request, res: Response, next: NextFunction) {
  const requestId = (req.header('x-request-id') ?? '').slice(0, 128) || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : (res.locals.routeLabel ?? 'unmatched');
    httpRequestDuration.observe({ method: req.method, route, status: String(res.statusCode) }, seconds);
    if (!QUIET_PATHS.has(req.path)) {
      requestContext.run({ requestId }, () =>
        logger.info(
          { method: req.method, path: req.originalUrl, status: res.statusCode, durationMs: Math.round(seconds * 1000) },
          'request completed',
        ),
      );
    }
  });

  requestContext.run(
    {
      requestId,
      userId: req.header('x-user-id') ?? undefined,
      role: req.header('x-user-role') ?? undefined,
    },
    next,
  );
}

/**
 * Rejects calls that did not come through the gateway or another service.
 * Disabled when INTERNAL_TOKEN is not set (handy for local debugging).
 */
export function internalTokenMiddleware(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.INTERNAL_TOKEN;
  if (!expected || QUIET_PATHS.has(req.path) || req.path.startsWith('/.well-known/')) return next();
  const given = req.header('x-internal-token') ?? '';
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length === b.length && timingSafeEqual(a, b)) return next();
  res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing or invalid internal token' } });
}
