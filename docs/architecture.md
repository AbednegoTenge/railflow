# RailFlow: Train Ticketing and Tracking System

Architecture and service contracts. Version 0.1, 19 December 2026.

RailFlow is a web-only train ticketing and live tracking platform built as a set of
independently deployable microservices. It is designed as a realistic workload for
practising production DevOps: every service is containerised, stateless, configured
through environment variables, observable, and owns its own data.

---

## 1. Users and apps

| User | App | What they do |
|---|---|---|
| Passenger | `web-passenger` | Search trips, pick seats, pay, get QR tickets, track their train live, cancel bookings |
| Station staff | `web-staff` | Scan or type a ticket code to validate it, see a trip's manifest, check passengers in |
| Admin | `web-admin` | Manage stations, routes, trains, coaches and schedules, cancel or delay trips, see sales and occupancy dashboards |

All three are separate React single-page apps, each built into its own nginx container.
They only talk to the backend through the API gateway.

---

## 2. Services

| # | Service | Language | Owns data | Port |
|---|---|---|---|---|
| 1 | `api-gateway` | TypeScript (NestJS) | none (Redis for rate limits) | 8080 |
| 2 | `auth-service` | TypeScript (NestJS) | `auth_db`: users, roles, refresh tokens | 3001 |
| 3 | `catalog-service` | TypeScript (NestJS) | `catalog_db`: stations, routes, trains, coaches, seats, trips | 3002 |
| 4 | `booking-service` | TypeScript (NestJS) | `booking_db`: bookings, booked seats; Redis: seat holds | 3003 |
| 5 | `payment-service` | TypeScript (NestJS) | `payment_db`: payments, refunds | 3004 |
| 6 | `ticket-service` | TypeScript (NestJS) | `ticket_db`: tickets, validations | 3005 |
| 7 | `notification-service` | TypeScript (NestJS) | `notification_db`: sent notifications log | 3006 |
| 8 | `tracking-service` | Go | Redis: latest positions; `tracking_db`: position history, delays | 3007 |
| 9 | `train-simulator` | Go | none | 3008 |
| 10 | `web-passenger` | React + Vite, served by nginx | none | 80 |
| 11 | `web-staff` | React + Vite, served by nginx | none | 80 |
| 12 | `web-admin` | React + Vite, served by nginx | none | 80 |

Shared infrastructure (run by you, provided in docker-compose for local dev):

- **PostgreSQL 16**: one logical database per service. In production these can be one cluster with separate databases and users, or separate instances.
- **Redis 7**: seat holds, rate limiting, live positions, websocket fan-out (pub/sub).
- **RabbitMQ 3.13**: one topic exchange, `rail.events`, for asynchronous events.
- **MailHog** (local only): catches outgoing email. Swap for real SMTP in production.
- **Observability** (optional in compose): Prometheus, Grafana, Loki, Tempo / Jaeger via an OpenTelemetry Collector.

### Architecture diagram

```
                    ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
                    │ web-passenger│ │  web-staff   │ │  web-admin   │
                    └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
                           └────────────────┼────────────────┘
                                            │ HTTPS + WebSocket
                                    ┌───────▼────────┐
                                    │  api-gateway   │  JWT check, rate limit,
                                    └───────┬────────┘  routing, request IDs
          ┌──────────────┬─────────────┬────┴─────┬──────────────┬──────────────┐
          ▼              ▼             ▼          ▼              ▼              ▼
     ┌─────────┐   ┌──────────┐  ┌──────────┐ ┌─────────┐  ┌──────────┐  ┌───────────┐
     │  auth   │   │ catalog  │  │ booking  │ │ payment │  │  ticket  │  │ tracking  │◄── train-simulator
     └────┬────┘   └────┬─────┘  └────┬─────┘ └────┬────┘  └────┬─────┘  └─────┬─────┘
          │             │             │            │            │              │
          └─────────────┴──────┬──────┴────────────┴────────────┴──────────────┘
                               ▼
                     ┌───────────────────┐        ┌──────────────────────┐
                     │ RabbitMQ          │───────►│ notification-service │──► SMTP
                     │ rail.events       │        └──────────────────────┘
                     └───────────────────┘
```

---

## 3. Platform conventions (every backend service)

These are the contract between the code and your infrastructure.

| Concern | Convention |
|---|---|
| Container | Multi-stage Dockerfile, non-root user, `HEALTHCHECK`-free (orchestrator does probes), listens on `PORT` |
| Config | 12-factor: everything via env vars, documented in each service's `.env.example` |
| Liveness | `GET /healthz` returns 200 if the process is up |
| Readiness | `GET /readyz` returns 200 only when DB, Redis and RabbitMQ connections it needs are healthy |
| Metrics | `GET /metrics` in Prometheus format: HTTP request count and latency histograms, plus business metrics (bookings, payments, validations) |
| Logs | JSON to stdout, one line per event, including `service`, `level`, `requestId`, `traceId` |
| Tracing | OpenTelemetry, OTLP exporter, enabled when `OTEL_EXPORTER_OTLP_ENDPOINT` is set |
| Request IDs | Gateway sets `X-Request-Id` if missing; all services pass it on and log it |
| DB migrations | Separate command (`npm run migrate` / `migrate` binary) so you can run them as an init container or CI job; services can also run them on boot when `MIGRATE_ON_START=true` |
| Seed data | `npm run seed` in auth and catalog creates demo users, stations, trains and a week of trips |
| Shutdown | Handles `SIGTERM`: stops accepting traffic, finishes in-flight requests and messages, then exits |
| Statelessness | No local disk state. Any instance can serve any request. Safe to scale horizontally |
| Service-to-service auth | Internal calls carry `X-Internal-Token` (shared secret from env). Replace with mTLS in a service mesh if you like |
| API style | REST + JSON under `/api/v1`. Errors are always `{ "error": { "code", "message", "details" } }` |

Each service lives in its own folder with no shared code imports, so each can have
its own pipeline, image and release cadence.

---

## 4. Authentication and roles

- `auth-service` issues **RS256 JWT access tokens** (15 min) and **opaque refresh tokens** (7 days, stored hashed, rotated on use).
- Public keys are published at `GET /.well-known/jwks.json`. The gateway validates tokens against this, so other services never need the private key.
- Roles: `PASSENGER`, `STAFF`, `ADMIN`. The gateway forwards `X-User-Id` and `X-User-Role` to downstream services after validation.
- Demo accounts created by seed: `passenger@railflow.dev`, `staff@railflow.dev`, `admin@railflow.dev` (password `Password123!`).

---

## 5. Gateway routes

| Path prefix | Upstream | Auth |
|---|---|---|
| `/api/v1/auth/*` | auth-service | public (login, register, refresh), JWT for `/me` |
| `/api/v1/trips/:id/availability` | booking-service | public |
| `/api/v1/trips/:id/manifest` | ticket-service | `STAFF`, `ADMIN` |
| `/api/v1/stations`, `/api/v1/trips`, `/api/v1/routes`, `/api/v1/trains` | catalog-service | public `GET`, `ADMIN` for writes |
| `/api/v1/holds/*`, `/api/v1/bookings/*` | booking-service | `PASSENGER` (own bookings), `STAFF` (read), `ADMIN` (all) |
| `/api/v1/payments/*` | payment-service | `PASSENGER` |
| `/api/v1/tickets/*` | ticket-service | `PASSENGER` (own), `STAFF` (validate), `ADMIN` |
| `/api/v1/notifications` | notification-service | `ADMIN` |
| `/api/v1/tracking/*` | tracking-service | public |
| `/ws/tracking` | tracking-service (WebSocket) | public |
| `/api/v1/internal/*` | blocked (404) | service-to-service only |

The gateway also applies per-IP rate limits (Redis-backed, stricter on login and register),
CORS for the three web origins, and strips any `X-User-*` or `X-Internal-Token` headers sent
by clients. Admin dashboard figures come from `GET /bookings/stats`, `/payments/stats` and
`/tickets/stats` (admin only) on each owning service.

---

## 6. Service APIs (summary)

### auth-service
- `POST /auth/register` → create passenger
- `POST /auth/login` → `{accessToken, refreshToken, user}`
- `POST /auth/refresh`, `POST /auth/logout`
- `GET /auth/me`
- `GET /users` (admin), `POST /users` (admin creates staff or admin)
- `GET /.well-known/jwks.json`

### catalog-service
- Stations: `GET/POST/PATCH/DELETE /stations` (code, name, city, lat, lng)
- Routes: `GET/POST /routes` an ordered list of stops with distance and minutes from origin
- Trains: `GET/POST /trains` with coaches (`FIRST`, `BUSINESS`, `ECONOMY`) and seat layouts
- Trips: `GET /trips?from=ACC&to=KSI&date=2026-12-20` search, `GET /trips/:id` (with stops, times, fare per class), `POST /trips` (admin), `POST /trips/:id/cancel`, `POST /trips/:id/delay`
- `GET /trips/:id/seatmap` seat layout (availability is merged in by booking-service)
- Internal: `GET /internal/trips/:id` full trip for other services

### booking-service
- `GET /trips/:tripId/availability` booked and held seat IDs
- `POST /holds` hold seats for 10 minutes (Redis `SET NX` with TTL per seat, atomic via Lua)
- `POST /bookings` from a hold → status `PENDING_PAYMENT`, price computed from catalog fares
- `GET /bookings`, `GET /bookings/:id`
- `POST /bookings/:id/cancel` → triggers refund when confirmed
- `GET /bookings/stats` (admin) totals, daily revenue, top routes
- Seats are booked for the whole trip, not per segment, to keep the model simple
- Expiry worker: bookings unpaid after 10 minutes → `EXPIRED`, seats released

Booking state machine:

```
PENDING_PAYMENT ──payment.succeeded──► CONFIRMED ──cancel / trip.cancelled──► CANCELLED (refund)
       │  ▲
       │  └── payment.failed (passenger may retry until expiry)
       ├──── 10 min without payment ──► EXPIRED
       └──── cancel / trip.cancelled ─► CANCELLED (no refund needed)

A payment that lands after a booking expired triggers booking.refund_requested.
```

### payment-service
- `POST /payments` `{bookingId, method: CARD | MOBILE_MONEY}` → calls the **mock provider**
- Mock provider rules: card ending `0002` declines, `0069` insufficient funds, `0119` times out; mobile money numbers ending `000` decline; everything else succeeds. Lets you test failure paths.
- `GET /payments/:id`, `GET /payments?bookingId=`
- Idempotency: `Idempotency-Key` header required on `POST /payments`
- Refunds are triggered by events, not by the user directly

### ticket-service
- On `booking.confirmed`: one ticket per seat, with a **signed QR payload** (Ed25519 signature over ticket ID, trip ID, seat, passenger name) so staff can validate even with a flaky connection
- `GET /tickets?bookingId=`, `GET /tickets/:id`, `GET /tickets/:id/qr.png`
- `POST /tickets/validate` `{code}` (staff) → `VALID`, `ALREADY_USED`, `WRONG_TRIP`, `CANCELLED`, `INVALID_SIGNATURE`, `TRAIN_DEPARTED`.
  Checks close once the train has left the passenger's boarding station: ticket-service asks tracking-service for the trip's `departedStops`.
  If tracking has no live state (or is down), it falls back to the timetable and closes checks 60 minutes after the scheduled departure, so a late train is never blocked because tracking is unavailable
- `GET /trips/:tripId/manifest` (staff) list of tickets and check-in status

### tracking-service (Go)
- `POST /internal/positions` from the simulator (or real GPS devices later): `{tripId, lat, lng, speedKmh, timestamp}`
- `GET /tracking/trips/:tripId` latest position, next stop, ETA, delay in minutes
- `GET /tracking/live` all active trains (for the map)
- `WS /ws/tracking?tripId=` pushes position updates. Redis pub/sub fans updates out across tracking replicas so it scales horizontally
- Computes delay against the schedule and publishes `trip.delayed` when delay crosses 5, 15, 30 and 60 minutes. It publishes directly (no outbox): positions arrive every few seconds, so a lost event is detected again on the next update

### train-simulator (Go)
- Every N seconds, fetches running trips from catalog and moves each train along its route on the real timetable, with dwell times and a stable random delay for some trips, posting positions to tracking-service
- Config: `TICK_SECONDS`, `LATE_TRIP_PERCENT`, `MAX_RANDOM_DELAY_MINUTES`

### notification-service
- Consumes events and sends emails: welcome, booking confirmed (with tickets), payment failed, booking expired, trip delayed, trip cancelled, refund issued
- Email templates are plain TypeScript functions producing HTML and text; SMTP via env vars
- `GET /notifications` (admin) lists recent emails

---

## 7. Events (RabbitMQ)

Exchange `rail.events` (topic, durable). Each consumer has its own durable queue with a
dead-letter queue (`<queue>.dlq`). Messages are JSON with an envelope:

```json
{
  "id": "uuid",
  "type": "booking.confirmed",
  "occurredAt": "2026-12-20T09:15:00Z",
  "source": "booking-service",
  "traceparent": "00-...",
  "data": { }
}
```

Producers use the **transactional outbox** pattern (event row written in the same DB
transaction, relayed to RabbitMQ by a background worker), so an event is never lost or
sent for a change that rolled back. Consumers are **idempotent** (processed event IDs
stored).

| Event | Producer | Consumers |
|---|---|---|
| `user.registered` | auth | notification |
| `trip.cancelled` | catalog | booking, notification |
| `trip.delayed` | catalog (manual), tracking (detected) | notification, booking (for passenger lookup) |
| `booking.created` | booking | payment (to expect a payment) |
| `booking.confirmed` | booking | ticket, notification |
| `booking.expired` | booking | notification |
| `booking.cancelled` | booking | payment (refund), ticket (void), notification |
| `booking.refund_requested` | booking | payment |
| `payment.succeeded` | payment | booking |
| `payment.failed` | payment | booking (records error), notification |
| `payment.refunded` | payment | notification |
| `ticket.issued` | ticket | notification |
| `ticket.validated` | ticket | (metrics, future analytics) |

### Main flow: book a ticket

```
Passenger      Gateway     Catalog     Booking        Payment       Ticket     Notification
   │ search ──────►│─────────►│            │              │             │             │
   │ seatmap ─────►│─────────►│◄───────────│ availability │             │             │
   │ hold seats ──►│──────────────────────►│ Redis TTL    │             │             │
   │ create booking►│─────────────────────►│ PENDING      │             │             │
   │ pay ─────────►│──────────────────────────────────────►│ mock charge│             │
   │               │                       │◄─payment.succeeded─────────│             │
   │               │                       │ CONFIRMED ──booking.confirmed──►│ issue  │
   │               │                       │                            │──ticket.issued──►│ email
   │ poll booking ►│──────────────────────►│ CONFIRMED + tickets        │             │
```

---

## 8. Data model (key tables)

- **auth_db**: `users(id, email, password_hash, full_name, role, created_at)`, `refresh_tokens(id, user_id, token_hash, expires_at, revoked_at)`, `outbox`
- **catalog_db**: `stations`, `routes`, `route_stops(route_id, station_id, seq, minutes_from_origin, km_from_origin)`, `trains`, `coaches(train_id, code, class, layout)`, `seats(coach_id, label)`, `trips(id, route_id, train_id, departure_at, status, delay_minutes)`, `fares(route_id, class, price_per_km)`, `outbox`
- **booking_db**: `bookings(id, user_id, trip_id, from_station, to_station, status, total_amount, currency, expires_at)`, `booking_seats(booking_id, seat_id, passenger_name, price)` with a unique index on `(trip_id, seat_id)` for active bookings, `outbox`, `processed_events`
- **payment_db**: `payments(id, booking_id, amount, method, status, provider_ref, idempotency_key)`, `refunds`, `outbox`, `processed_events`
- **ticket_db**: `tickets(id, booking_id, trip_id, seat_id, passenger_name, code, signature, status)`, `validations(ticket_id, staff_id, result, at)`, `outbox`, `processed_events`
- **tracking_db**: `positions(trip_id, lat, lng, speed, recorded_at)` (time-ordered, prunable), `trip_delays`
- **notification_db**: `notifications(id, event_id, channel, recipient, template, status, sent_at)`, `processed_events`

Currency is GHS by default; seed data uses Ghanaian stations (Accra, Tema, Kumasi,
Takoradi, Nsawam, etc.) so the demo looks real. Easy to change.

---

## 9. Repository layout

```
train-ticketing/
├── docs/                     architecture, runbooks
├── services/
│   ├── api-gateway/
│   ├── auth-service/
│   ├── catalog-service/
│   ├── booking-service/
│   ├── payment-service/
│   ├── ticket-service/
│   ├── notification-service/
│   ├── tracking-service/     (Go)
│   └── train-simulator/      (Go)
├── web/
│   ├── web-passenger/
│   ├── web-staff/
│   └── web-admin/
├── deploy/
│   ├── docker-compose.yml           full local stack
│   ├── docker-compose.observability.yml
│   └── postgres-init/               creates one DB + user per service
├── scripts/                  generate-keys.sh, smoke-test.sh
├── Makefile                  keys, up, up-obs, down, clean, logs, smoke
└── README.md
```

Each service folder contains: `Dockerfile`, `.dockerignore`, `.env.example`, `README.md`,
source, unit tests, and its own lockfile. No Kubernetes manifests, Helm charts or CI
pipelines are included: those are yours to build.

---

## 10. What you get to practise (suggested DevOps exercises)

- One CI pipeline per service, triggered by path filters in the monorepo
- Image builds, scanning (Trivy), signing (cosign), pushing to a registry
- Kubernetes manifests or Helm charts, with probes wired to `/healthz` and `/readyz`
- Migrations as init containers or pre-deploy jobs
- Secrets management (JWT keys, DB passwords, internal token)
- Horizontal autoscaling on the gateway, booking and tracking services (websocket sticky sessions not needed thanks to Redis pub/sub)
- Canary or blue-green rollouts of a single service
- Prometheus alerts (error rate, p95 latency, DLQ depth, booking expiry rate) and Grafana dashboards
- Distributed tracing across the booking saga
- Chaos tests: kill payment-service mid-booking and watch the saga recover

---

## 11. Build order

1. **This doc** (done)
2. **Core booking flow** (done): compose stack, gateway, auth, catalog, booking, payment, ticket
3. **Tracking and notifications** (done): tracking-service, train-simulator, notification-service
4. **Web apps** (done): passenger, staff, admin
