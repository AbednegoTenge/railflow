CREATE TABLE payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID NOT NULL,
  user_id         UUID NOT NULL,
  amount          NUMERIC(10, 2) NOT NULL,
  currency        TEXT NOT NULL,
  method          TEXT NOT NULL CHECK (method IN ('CARD', 'MOBILE_MONEY')),
  status          TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED')),
  provider_ref    TEXT,
  failure_reason  TEXT,
  payer_hint      TEXT,
  idempotency_key TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX payments_booking_idx ON payments (booking_id);
-- At most one successful payment per booking.
CREATE UNIQUE INDEX payments_one_success_per_booking ON payments (booking_id) WHERE status IN ('SUCCEEDED', 'REFUNDED');

CREATE TABLE refunds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id   UUID NOT NULL REFERENCES payments (id),
  amount       NUMERIC(10, 2) NOT NULL,
  reason       TEXT NOT NULL,
  provider_ref TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payment_id)
);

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
