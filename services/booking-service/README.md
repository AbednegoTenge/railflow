# booking-service

Seat holds in Redis (atomic Lua script, 10 min TTL), bookings with a unique index preventing double booking, unpaid booking expiry worker. Consumes `payment.*` and `trip.cancelled`; emits `booking.*`.

## Run

```bash
npm ci && npm run build
node dist/migrate-cli.js   # apply migrations
node dist/main.js
```

Or build the image: `docker build -t railflow/booking-service .`

## Endpoints for your platform

- `GET /healthz` liveness
- `GET /readyz` readiness (Postgres, RabbitMQ, Redis)
- `GET /metrics` Prometheus

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Port to listen on | 3003 |
| `LOG_LEVEL` | pino level: debug, info, warn, error | info |
| `INTERNAL_TOKEN` | Shared secret required on every non-health request | (unset = disabled) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Turns on tracing, e.g. http://otel-collector:4318 | (unset) |
| `SHUTDOWN_DELAY_MS` | Wait after SIGTERM before closing the server | 3000 |
| `DATABASE_URL` | Postgres connection string | required |
| `DB_POOL_MAX` | Max DB connections per replica | 10 |
| `RABBITMQ_URL` | RabbitMQ connection string | required |
| `MIGRATE_ON_START` | Run migrations on boot | false |
| `OUTBOX_POLL_MS` | Outbox relay interval | 500 |
| `EVENT_PREFETCH` | Unacked messages per consumer | 10 |
| `REDIS_URL` |  | redis://localhost:6379 |
| `CATALOG_SERVICE_URL` |  | http://localhost:3002 |
| `SEAT_HOLD_SECONDS` |  | 600 |
| `BOOKING_PAYMENT_MINUTES` | Time to pay before a booking expires | 10 |
| `EXPIRY_INTERVAL_MS` | Expiry worker interval | 15000 |
