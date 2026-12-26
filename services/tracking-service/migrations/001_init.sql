CREATE TABLE positions (
  id          BIGSERIAL PRIMARY KEY,
  trip_id     UUID NOT NULL,
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  speed_kmh   DOUBLE PRECISION NOT NULL,
  delay_min   INT NOT NULL DEFAULT 0,
  recorded_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX positions_trip_time_idx ON positions (trip_id, recorded_at DESC);
CREATE INDEX positions_time_idx ON positions (recorded_at);

CREATE TABLE trip_delays (
  trip_id     UUID NOT NULL,
  level_min   INT NOT NULL,
  delay_min   INT NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, level_min)
);
