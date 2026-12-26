# api-gateway

Public entry point. Verifies JWTs against auth-service's JWKS, applies Redis rate limits, strips spoofed identity headers, adds `X-User-*` and `X-Internal-Token`, and proxies to the right service (including the `/ws/tracking` WebSocket). Blocks `/api/v1/internal/*`.

## Run

```bash
npm ci && npm run build
node dist/main.js
```

Or build the image: `docker build -t railflow/api-gateway .`

## Endpoints for your platform

- `GET /healthz` liveness
- `GET /readyz` readiness (Redis when configured)
- `GET /metrics` Prometheus

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Port to listen on | 8080 |
| `LOG_LEVEL` | pino level: debug, info, warn, error | info |
| `INTERNAL_TOKEN` | Shared secret required on every non-health request | (unset = disabled) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Turns on tracing, e.g. http://otel-collector:4318 | (unset) |
| `SHUTDOWN_DELAY_MS` | Wait after SIGTERM before closing the server | 3000 |
| `AUTH_SERVICE_URL` |  | http://localhost:3001 |
| `CATALOG_SERVICE_URL` |  | http://localhost:3002 |
| `BOOKING_SERVICE_URL` |  | http://localhost:3003 |
| `PAYMENT_SERVICE_URL` |  | http://localhost:3004 |
| `TICKET_SERVICE_URL` |  | http://localhost:3005 |
| `NOTIFICATION_SERVICE_URL` | | http://localhost:3006
| `TRACKING_SERVICE_URL` |  | http://localhost:3007 |
| `AUTH_JWKS_URL` | Where to fetch signing keys | AUTH_SERVICE_URL/.well-known/jwks.json |
| `REDIS_URL` | Rate limit store (fails open if down) | (unset = no limits) |
| `RATE_LIMIT_PER_MINUTE` | Per IP | 300 |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Per IP on login and register | 20 |
| `CORS_ORIGINS` | Comma-separated web app origins | localhost:5173-5175 |
| `UPSTREAM_TIMEOUT_MS` |  | 15000 |
