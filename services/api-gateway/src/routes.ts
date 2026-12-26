import { env } from './platform/config';

export interface Upstream {
  name: string;
  url: string;
}

export const upstreams = {
  auth: { name: 'auth-service', url: env('AUTH_SERVICE_URL', 'http://localhost:3001') },
  catalog: { name: 'catalog-service', url: env('CATALOG_SERVICE_URL', 'http://localhost:3002') },
  booking: { name: 'booking-service', url: env('BOOKING_SERVICE_URL', 'http://localhost:3003') },
  payment: { name: 'payment-service', url: env('PAYMENT_SERVICE_URL', 'http://localhost:3004') },
  ticket: { name: 'ticket-service', url: env('TICKET_SERVICE_URL', 'http://localhost:3005') },
  notification: { name: 'notification-service', url: env('NOTIFICATION_SERVICE_URL', 'http://localhost:3006') },
  tracking: { name: 'tracking-service', url: env('TRACKING_SERVICE_URL', 'http://localhost:3007') },
} satisfies Record<string, Upstream>;

export interface RouteRule {
  pattern: RegExp;
  upstream: Upstream;
  /** Requests allowed without a signed-in user. */
  public?: (method: string, path: string) => boolean;
}

const readOnly = (method: string) => method === 'GET' || method === 'HEAD';

/** First match wins, so more specific rules come first. */
export const routes: RouteRule[] = [
  { pattern: /^\/api\/v1\/internal(\/|$)/, upstream: { name: 'blocked', url: '' } },
  {
    pattern: /^\/api\/v1\/auth(\/|$)/,
    upstream: upstreams.auth,
    public: (_m, p) => /^\/api\/v1\/auth\/(login|register|refresh|logout)$/.test(p),
  },
  { pattern: /^\/api\/v1\/users(\/|$)/, upstream: upstreams.auth },
  { pattern: /^\/api\/v1\/trips\/[^/]+\/availability$/, upstream: upstreams.booking, public: readOnly },
  { pattern: /^\/api\/v1\/trips\/[^/]+\/manifest$/, upstream: upstreams.ticket },
  { pattern: /^\/api\/v1\/(stations|routes|trains|trips)(\/|$)/, upstream: upstreams.catalog, public: readOnly },
  { pattern: /^\/api\/v1\/(holds|bookings)(\/|$)/, upstream: upstreams.booking },
  { pattern: /^\/api\/v1\/payments(\/|$)/, upstream: upstreams.payment },
  { pattern: /^\/api\/v1\/tickets(\/|$)/, upstream: upstreams.ticket, public: (m, p) => readOnly(m) && p === '/api/v1/tickets/public-key' },
  { pattern: /^\/api\/v1\/notifications(\/|$)/, upstream: upstreams.notification },
  { pattern: /^\/api\/v1\/tracking(\/|$)/, upstream: upstreams.tracking, public: readOnly },
];

export function matchRoute(path: string): RouteRule | undefined {
  return routes.find((r) => r.pattern.test(path));
}
