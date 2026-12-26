# tracking-service (Go)

Receives GPS positions from trains (here, the train simulator), works out where each train is on
its route, its next stop, ETA and how late it is against the timetable, and pushes updates to
browsers over WebSocket. Publishes `trip.delayed` the first time a train passes 5, 15, 30 and 60
minutes late.

Scaling: latest positions live in Redis and every update goes through Redis pub/sub, so any number
of replicas can serve WebSocket clients without sticky sessions.

## Run

```bash
go run . migrate   # apply migrations
go run .           # start
go test ./...      # unit tests for the delay maths
```

Image: `docker build -t railflow/tracking-service .` (distroless, about 50 MB). Run migrations
with the same image: `docker run railflow/tracking-service migrate`.

## API

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/v1/tracking/live` | All trains seen in the last 10 minutes |
| `GET` | `/api/v1/tracking/trips/{tripId}` | Latest state of one train |
| `GET` | `/api/v1/tracking/trips/{tripId}/history` | Recent positions, oldest first |
| `POST` | `/api/v1/internal/positions` | `{tripId, lat, lng, speedKmh, recordedAt}` from trains |
| `WS` | `/ws/tracking?tripId=` | `snapshot` message, then `update` messages. Omit `tripId` for all trains |
| `GET` | `/healthz`, `/readyz`, `/metrics` | `readyz` checks Postgres, Redis, RabbitMQ |

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | | 3007 |
| `DATABASE_URL` | Postgres | required |
| `REDIS_URL` | Latest state and pub/sub | redis://localhost:6379 |
| `RABBITMQ_URL` | For `trip.delayed` | amqp://guest:guest@localhost:5672/ |
| `CATALOG_SERVICE_URL` | Timetables | http://localhost:3002 |
| `INTERNAL_TOKEN` | Required on API calls when set | |
| `POSITION_RETENTION_HOURS` | Older positions are pruned hourly | 48 |
| `MIGRATE_ON_START` | | false |
| `SHUTDOWN_DELAY_MS` | | 3000 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Enables tracing | |
| `LOG_LEVEL` | `debug` for more | info |
