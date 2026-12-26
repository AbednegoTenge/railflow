# payment-service

Charges bookings through a mock provider (see the root README for test card numbers), with required `Idempotency-Key` headers. Refunds on `booking.cancelled` and `booking.refund_requested`. Emits `payment.*`.

## Run

```bash
npm ci && npm run build
node dist/migrate-cli.js   # apply migrations
node dist/main.js
```

Or build the image: `docker build -t railflow/payment-service .`

## Endpoints for your platform

- `GET /healthz` liveness
- `GET /readyz` readiness (Postgres, RabbitMQ)
- `GET /metrics` Prometheus

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Port to listen on | 3004 |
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
| `BOOKING_SERVICE_URL` |  | http://localhost:3003 |
| `MOCK_LATENCY_MS` | Average provider delay | 600 |
| `MOCK_FAILURE_RATE` | Random failure probability 0..1 | 0 |
