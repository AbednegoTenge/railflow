# catalog-service

Network and timetable: stations, routes with stops and fares, trains with coaches and seats, trips. Owns pricing (`/internal/trips/:id/quote`). Emits `trip.cancelled` and `trip.delayed`.

## Run

```bash
npm ci && npm run build
node dist/migrate-cli.js   # apply migrations
node dist/seed.js          # demo data
node dist/main.js
```

Or build the image: `docker build -t railflow/catalog-service .`

## Endpoints for your platform

- `GET /healthz` liveness
- `GET /readyz` readiness (Postgres, RabbitMQ)
- `GET /metrics` Prometheus

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Port to listen on | 3002 |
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
| `TIMEZONE` | Time zone for dates in searches and timetables | Africa/Accra |
| `CURRENCY` |  | GHS |
| `SEED_DAYS` | Days of trips created by `node dist/seed.js` | 14 |
