# RailFlow

A train ticketing and live tracking platform built as microservices, designed as a realistic
workload for practising production DevOps. Passengers search trips, pick seats, pay and get
QR tickets; station staff scan tickets; admins run the network and timetable.

See [docs/architecture.md](docs/architecture.md) for the full design.

## Services

| Service | Stack | Port | What it does |
|---|---|---|---|
| `api-gateway` | NestJS | 8080 | Single entry point: JWT checks, rate limits, routing, WebSocket proxy |
| `auth-service` | NestJS | 3001 | Accounts, roles, JWT (RS256) and refresh tokens, JWKS |
| `catalog-service` | NestJS | 3002 | Stations, routes, trains, seat layouts, trips, fares |
| `booking-service` | NestJS | 3003 | Seat holds (Redis), bookings, expiry, cancellations |
| `payment-service` | NestJS | 3004 | Mock card and mobile money payments, refunds |
| `ticket-service` | NestJS | 3005 | Signed QR tickets, staff validation, trip manifests |
| `notification-service` | NestJS | 3006 | Emails for tickets, payment failures, delays, cancellations and refunds |
| `tracking-service` | Go | 3007 | Live train positions, delays, WebSocket updates |
| `train-simulator` | Go | 3008 | Moves trains along their routes for demos |
| `web-passenger` | React + nginx | 3000 | Passenger site: search, seats, pay, tickets, live map |
| `web-staff` | React + nginx | 3100 | Staff app: trip list, QR scanner, manifest |
| `web-admin` | React + nginx | 3200 | Admin dashboard: KPIs, timetable, bookings, network, users, emails |

Backing services: PostgreSQL (one database and login per service), Redis, RabbitMQ, Mailpit.

## Run it locally

Requirements: Docker with Compose v2, `make`, `openssl`, and `jq` for the smoke test.

```bash
make up        # generates deploy/.env secrets, builds images, starts everything
make ps        # all *-migrate jobs should show "Exited (0)", services "running"
make smoke     # books, pays, scans and cancels a ticket through the gateway
```

Trains run on the real timetable (Africa/Accra time), so the live map is busiest between 06:00 and 21:00.
About 40% of trips run a little late on purpose, which triggers `trip.delayed` events and emails.

- Passenger site: http://localhost:3000
- Staff app: http://localhost:3100 (staff login)
- Admin dashboard: http://localhost:3200 (admin login)
- API gateway: http://localhost:8080
- RabbitMQ console: http://localhost:15672 (user `railflow`, password from `deploy/.env`)
- Mailpit (caught emails): http://localhost:8025
- `make up-obs` also starts Prometheus (:9090), Grafana (:3300) and Jaeger (:16686) with tracing on.

Demo accounts (password `Password123!`): `passenger@railflow.dev`, `staff@railflow.dev`, `admin@railflow.dev`.

### Mock payment rules

| Input | Result |
|---|---|
| Card ending `0002` | Declined |
| Card ending `0069` | Insufficient funds |
| Card ending `0119` | Provider times out after 10s |
| Mobile money number ending `000` | Declined |
| Anything else | Succeeds |

`MOCK_FAILURE_RATE` (0 to 1) adds random failures, `MOCK_LATENCY_MS` sets provider delay.

## The contract with your infrastructure

The web apps are static nginx containers that run as a non-root user on port 8080 and serve `/healthz`.
Set `API_URL` to the gateway's public address; it is written into `/config.js` when the container starts.
For local development run `npm install && npm run dev` in a web folder (ports 5173, 5174, 5175).

Every backend service:

- reads all config from environment variables (see each service's README and `deploy/docker-compose.yml`)
- serves `GET /healthz` (liveness), `GET /readyz` (readiness: checks its DB, Redis, RabbitMQ) and `GET /metrics` (Prometheus)
- logs JSON to stdout with `service`, `requestId` and `traceId`
- exports OpenTelemetry traces when `OTEL_EXPORTER_OTLP_ENDPOINT` is set
- runs migrations with a separate command (`node dist/migrate-cli.js`), or on boot with `MIGRATE_ON_START=true`
- handles `SIGTERM` gracefully: fails readiness, waits `SHUTDOWN_DELAY_MS` (default 3s), drains, exits
- is stateless and safe to run with several replicas (outbox relay and expiry worker use `SKIP LOCKED`)
- rejects calls without the shared `X-Internal-Token` (set `INTERNAL_TOKEN`), except health and metrics

Secrets you must provide in production: `INTERNAL_TOKEN`, `JWT_PRIVATE_KEY` (RSA PKCS#8 PEM, auth-service),
`TICKET_SIGNING_KEY` (Ed25519 PKCS#8 PEM, ticket-service), and each service's `DATABASE_URL`, `RABBITMQ_URL`, `REDIS_URL`.
`scripts/generate-keys.sh` shows how to create them.

No CI pipelines, Kubernetes manifests or Terraform are included: those are yours to build.

## Repository layout

```
services/<name>/        one folder per service: Dockerfile, package.json or go.mod, src, migrations
deploy/                 docker-compose files, Postgres init script, Prometheus config
scripts/                key generation and the end-to-end smoke test
docs/                   architecture
```

Each Node service contains its own copy of a small `src/platform/` folder (config, logging, metrics,
health, events, DB) rather than importing a shared package, so every service builds and ships on its own.
