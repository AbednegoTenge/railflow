# notification-service

Turns domain events into emails: welcome, tickets issued, payment failed, booking expired,
booking cancelled, refund issued and train delayed (sent to every confirmed passenger on the trip).
Each (event, recipient) pair is sent at most once, even when RabbitMQ redelivers. Failed sends are
retried with backoff and end up in `notification-service.emails.dlq`.

## Run

```bash
npm ci && npm run build
node dist/migrate-cli.js
node dist/main.js
```

## Endpoints for your platform

- `GET /healthz`, `GET /readyz` (Postgres, RabbitMQ, SMTP), `GET /metrics`
- `GET /api/v1/notifications` (admin) recent emails and their status

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | | 3006 |
| `DATABASE_URL` | Postgres connection string | required |
| `RABBITMQ_URL` | RabbitMQ connection string | required |
| `BOOKING_SERVICE_URL` | To look up passengers for delay emails | http://localhost:3003 |
| `SMTP_HOST`, `SMTP_PORT` | Mail server (MailHog locally) | localhost, 1025 |
| `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | For a real provider | off |
| `MAIL_FROM` | Sender | RailFlow <no-reply@railflow.dev> |
| `WEB_PASSENGER_URL` | Links in emails | http://localhost:3000 |
| `TIMEZONE` | Times shown in emails | Africa/Accra |
| `INTERNAL_TOKEN`, `LOG_LEVEL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `MIGRATE_ON_START` | As other services | |
