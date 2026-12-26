import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { createProxyMiddleware, RequestHandler } from 'http-proxy-middleware';
import { envInt } from './platform/config';
import { logger } from './platform/logger';
import { counter } from './platform/metrics';
import { currentRequestId } from './platform/request-context';
import { verifyAccessToken } from './jwt';
import { isRateLimited } from './rate-limit';
import { Upstream, matchRoute, upstreams } from './routes';

const upstreamErrors = counter('gateway_upstream_errors_total', 'Upstream failures seen by the gateway', ['upstream']);
const SPOOFABLE = ['x-user-id', 'x-user-role', 'x-user-email', 'x-user-name', 'x-internal-token'];

type Proxy = RequestHandler<Request, Response>;
const proxies = new Map<string, Proxy>();

function proxyFor(upstream: Upstream): Proxy {
  let proxy = proxies.get(upstream.name);
  if (!proxy) {
    proxy = createProxyMiddleware<Request, Response>({
      target: upstream.url,
      changeOrigin: true,
      xfwd: true,
      proxyTimeout: envInt('UPSTREAM_TIMEOUT_MS', 15_000),
      ws: upstream === upstreams.tracking,
      on: {
        error: (err, _req, res) => {
          upstreamErrors.inc({ upstream: upstream.name });
          logger.error({ err: err.message, upstream: upstream.name }, 'upstream request failed');
          const r = res as Response;
          if ('headersSent' in r && !r.headersSent) {
            r.status(502).json({ error: { code: 'BAD_GATEWAY', message: `${upstream.name} is unavailable` } });
          } else {
            (res as unknown as Socket).destroy?.();
          }
        },
      },
    });
    proxies.set(upstream.name, proxy);
  }
  return proxy;
}

function stripSpoofedHeaders(req: IncomingMessage) {
  for (const h of SPOOFABLE) delete req.headers[h];
}

/** Routing, authentication, rate limiting and header injection for every /api request. */
export async function gatewayMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith('/api/')) return next();

  const rule = matchRoute(req.path);
  if (!rule || rule.upstream.name === 'blocked') {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } });
  }
  res.locals.routeLabel = rule.upstream.name;

  const ip = req.ip ?? 'unknown';
  const rl = await isRateLimited(ip, req.path);
  res.setHeader('X-RateLimit-Limit', String(rl.limit));
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (rl.limited) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down' } });
  }

  stripSpoofedHeaders(req);
  const auth = req.header('authorization');
  if (auth?.startsWith('Bearer ')) {
    try {
      const user = await verifyAccessToken(auth.slice(7));
      req.headers['x-user-id'] = user.id;
      req.headers['x-user-role'] = user.role;
      req.headers['x-user-email'] = user.email;
      req.headers['x-user-name'] = encodeURIComponent(user.name);
    } catch {
      return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Your session has expired, please sign in again' } });
    }
  } else if (!rule.public?.(req.method, req.path)) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in required' } });
  }

  req.headers['x-internal-token'] = process.env.INTERNAL_TOKEN ?? '';
  req.headers['x-request-id'] = currentRequestId() ?? '';
  return proxyFor(rule.upstream)(req, res, next);
}

/** WebSocket upgrades for live tracking: /ws/tracking -> tracking-service. */
export function handleUpgrade(req: IncomingMessage, socket: Socket, head: Buffer) {
  if (!req.url?.startsWith('/ws/tracking')) {
    socket.destroy();
    return;
  }
  stripSpoofedHeaders(req);
  req.headers['x-internal-token'] = process.env.INTERNAL_TOKEN ?? '';
  proxyFor(upstreams.tracking).upgrade(req as Request, socket, head);
}
