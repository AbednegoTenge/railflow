CREATE TABLE bookings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference      TEXT NOT NULL UNIQUE,
  user_id        UUID NOT NULL,
  user_email     TEXT,
  user_name      TEXT,
  trip_id        UUID NOT NULL,
  route_name     TEXT NOT NULL,
  train_name     TEXT NOT NULL,
  from_station   TEXT NOT NULL,
  from_name      TEXT NOT NULL,
  to_station     TEXT NOT NULL,
  to_name        TEXT NOT NULL,
  departure_at   TIMESTAMPTZ NOT NULL,
  arrival_at     TIMESTAMPTZ NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
  total_amount   NUMERIC(10, 2) NOT NULL,
  currency       TEXT NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL,
  last_payment_error TEXT,
  cancel_reason  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at   TIMESTAMPTZ,
  cancelled_at   TIMESTAMPTZ
);
CREATE INDEX bookings_user_idx ON bookings (user_id, created_at DESC);
CREATE INDEX bookings_trip_idx ON bookings (trip_id);
CREATE INDEX bookings_pending_idx ON bookings (expires_at) WHERE status = 'PENDING_PAYMENT';

CREATE TABLE booking_seats (
  booking_id     UUID NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  trip_id        UUID NOT NULL,
  seat_id        UUID NOT NULL,
  seat_label     TEXT NOT NULL,
  seat_class     TEXT NOT NULL,
  passenger_name TEXT NOT NULL,
  price          NUMERIC(10, 2) NOT NULL,
  active         BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (booking_id, seat_id)
);
-- The real double-booking guard: a seat can be in only one active booking per trip.
CREATE UNIQUE INDEX booking_seats_active_key ON booking_seats (trip_id, seat_id) WHERE active;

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
