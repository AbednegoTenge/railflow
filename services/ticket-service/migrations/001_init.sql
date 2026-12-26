CREATE TABLE tickets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code              TEXT NOT NULL UNIQUE,
  booking_id        UUID NOT NULL,
  booking_reference TEXT NOT NULL,
  user_id           UUID NOT NULL,
  trip_id           UUID NOT NULL,
  seat_id           UUID NOT NULL,
  seat_label        TEXT NOT NULL,
  seat_class        TEXT NOT NULL,
  passenger_name    TEXT NOT NULL,
  route_name        TEXT NOT NULL,
  train_name        TEXT NOT NULL,
  from_station      TEXT NOT NULL,
  from_name         TEXT NOT NULL,
  to_station        TEXT NOT NULL,
  to_name           TEXT NOT NULL,
  departure_at      TIMESTAMPTZ NOT NULL,
  arrival_at        TIMESTAMPTZ NOT NULL,
  qr_payload        TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'USED', 'VOID')),
  used_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (booking_id, seat_id)
);
CREATE INDEX tickets_trip_idx ON tickets (trip_id);
CREATE INDEX tickets_user_idx ON tickets (user_id);

CREATE TABLE validations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id  UUID REFERENCES tickets (id),
  staff_id   UUID NOT NULL,
  trip_id    UUID,
  result     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX validations_created_idx ON validations (created_at);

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
