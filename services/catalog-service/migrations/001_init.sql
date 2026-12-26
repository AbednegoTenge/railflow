CREATE TABLE stations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  city       TEXT NOT NULL,
  region     TEXT,
  lat        DOUBLE PRECISION NOT NULL,
  lng        DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE routes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE route_stops (
  route_id            UUID NOT NULL REFERENCES routes (id) ON DELETE CASCADE,
  seq                 INT NOT NULL,
  station_id          UUID NOT NULL REFERENCES stations (id),
  minutes_from_origin INT NOT NULL,
  km_from_origin      NUMERIC(8, 2) NOT NULL,
  dwell_minutes       INT NOT NULL DEFAULT 2,
  PRIMARY KEY (route_id, seq),
  UNIQUE (route_id, station_id)
);

CREATE TABLE fares (
  route_id     UUID NOT NULL REFERENCES routes (id) ON DELETE CASCADE,
  class        TEXT NOT NULL CHECK (class IN ('FIRST', 'BUSINESS', 'ECONOMY')),
  base_fare    NUMERIC(10, 2) NOT NULL,
  price_per_km NUMERIC(10, 4) NOT NULL,
  PRIMARY KEY (route_id, class)
);

CREATE TABLE trains (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE coaches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  train_id      UUID NOT NULL REFERENCES trains (id) ON DELETE CASCADE,
  code          TEXT NOT NULL,
  class         TEXT NOT NULL CHECK (class IN ('FIRST', 'BUSINESS', 'ECONOMY')),
  position      INT NOT NULL,
  seat_rows     INT NOT NULL,
  seats_per_row INT NOT NULL,
  UNIQUE (train_id, code)
);

CREATE TABLE seats (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_id UUID NOT NULL REFERENCES coaches (id) ON DELETE CASCADE,
  label    TEXT NOT NULL,
  seat_row INT NOT NULL,
  seat_col INT NOT NULL,
  UNIQUE (coach_id, label)
);

CREATE TABLE trips (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id      UUID NOT NULL REFERENCES routes (id),
  train_id      UUID NOT NULL REFERENCES trains (id),
  departure_at  TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CANCELLED')),
  delay_minutes INT NOT NULL DEFAULT 0,
  cancel_reason TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (route_id, departure_at)
);
CREATE INDEX trips_departure_idx ON trips (departure_at);

-- Transactional outbox: events are written here in the same transaction as the change,
-- then published to RabbitMQ by the relay.
CREATE TABLE outbox (
  id           UUID PRIMARY KEY,
  type         TEXT NOT NULL,
  payload      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);
CREATE INDEX outbox_unpublished_idx ON outbox (created_at) WHERE published_at IS NULL;

-- Idempotent consumers: each event is handled at most once per queue.
CREATE TABLE processed_events (
  event_id     UUID NOT NULL,
  consumer     TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, consumer)
);
