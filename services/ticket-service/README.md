# ticket-service

Issues one ticket per seat on `booking.confirmed`, each with an Ed25519-signed QR payload. Staff validate by QR or short code; voids tickets on `booking.cancelled`. Emits `ticket.issued`, `ticket.validated`.

## Run

```bash
npm ci && npm run build
node dist/migrate-cli.js   # apply migrations
node dist/main.js
```

Or build the image: `docker build -t railflow/ticket-service .`

## Endpoints for your platform

- `GET /healthz` liveness
- `GET /readyz` readiness (Postgres, RabbitMQ)
- `GET /metrics` Prometheus

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Port to listen on | 3005 |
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
| `TRACKING_SERVICE_URL` | Live train state, used to close boarding checks once a train has left the passenger's station | http://localhost:3007 |
| `BOARDING_FALLBACK_CLOSE_MINUTES` | If tracking has no live state for the trip, close checks this long after the scheduled departure | 60 |
| `TICKET_SIGNING_KEY` | Ed25519 PKCS#8 PEM. Required in production | dev: generated |
