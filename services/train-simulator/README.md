# train-simulator (Go)

Stands in for the GPS units on trains. Every few seconds it asks catalog-service for trips that are
running, works out where each train should be from the timetable (with station dwell times, gentle
acceleration and braking, a little GPS noise and a stable random delay for some trips) and posts the
position to tracking-service.

Trips follow the real clock in `Africa/Accra`, so there is most traffic between 06:00 and 21:00.
Admin delays set in catalog-service are applied too.

## Run

```bash
go run .
```

## Endpoints

`GET /healthz`, `GET /readyz` (fails if no successful tick recently), `GET /metrics`.

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | | 3008 |
| `CATALOG_SERVICE_URL` | | http://localhost:3002 |
| `TRACKING_SERVICE_URL` | | http://localhost:3007 |
| `INTERNAL_TOKEN` | Sent on every call | |
| `TICK_SECONDS` | How often positions are sent | 5 |
| `LATE_TRIP_PERCENT` | Share of trips that run late | 40 |
| `MAX_RANDOM_DELAY_MINUTES` | Upper bound of that delay | 25 |
