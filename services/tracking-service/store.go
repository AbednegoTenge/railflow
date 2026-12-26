package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

const activeKey = "tracking:active"

// Store keeps the latest state per train in Redis and the position history in Postgres.
type Store struct {
	rdb  *redis.Client
	pool *pgxpool.Pool
}

func stateKey(tripID string) string { return "tracking:state:" + tripID }

func (s *Store) Save(ctx context.Context, st TrainState) error {
	payload, err := json.Marshal(st)
	if err != nil {
		return err
	}
	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, stateKey(st.TripID), payload, 30*time.Minute)
	pipe.ZAdd(ctx, activeKey, redis.Z{Score: float64(st.RecordedAt.Unix()), Member: st.TripID})
	pipe.Publish(ctx, updatesChannel, payload)
	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx,
		`INSERT INTO positions (trip_id, lat, lng, speed_kmh, delay_min, recorded_at) VALUES ($1, $2, $3, $4, $5, $6)`,
		st.TripID, st.Lat, st.Lng, st.SpeedKmh, st.DelayMinutes, st.RecordedAt)
	return err
}

func (s *Store) Get(ctx context.Context, tripID string) (*TrainState, error) {
	raw, err := s.rdb.Get(ctx, stateKey(tripID)).Bytes()
	if err == redis.Nil {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var st TrainState
	return &st, json.Unmarshal(raw, &st)
}

// Snapshot returns every train seen in the last 10 minutes (or just one trip).
func (s *Store) Snapshot(ctx context.Context, tripID string) ([]TrainState, error) {
	if tripID != "" {
		st, err := s.Get(ctx, tripID)
		if err != nil || st == nil {
			return []TrainState{}, err
		}
		return []TrainState{*st}, nil
	}
	cutoff := time.Now().Add(-10 * time.Minute).Unix()
	s.rdb.ZRemRangeByScore(ctx, activeKey, "-inf", strconv.FormatInt(cutoff, 10))
	ids, err := s.rdb.ZRange(ctx, activeKey, 0, -1).Result()
	if err != nil {
		return nil, err
	}
	activeTrains.Set(float64(len(ids)))
	out := make([]TrainState, 0, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	keys := make([]string, len(ids))
	for i, id := range ids {
		keys[i] = stateKey(id)
	}
	vals, err := s.rdb.MGet(ctx, keys...).Result()
	if err != nil {
		return nil, err
	}
	for _, v := range vals {
		if str, ok := v.(string); ok {
			var st TrainState
			if json.Unmarshal([]byte(str), &st) == nil {
				out = append(out, st)
			}
		}
	}
	return out, nil
}

type HistoryPoint struct {
	Lat        float64   `json:"lat"`
	Lng        float64   `json:"lng"`
	SpeedKmh   float64   `json:"speedKmh"`
	Delay      int       `json:"delayMinutes"`
	RecordedAt time.Time `json:"recordedAt"`
}

func (s *Store) History(ctx context.Context, tripID string, limit int) ([]HistoryPoint, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT lat, lng, speed_kmh, delay_min, recorded_at FROM positions WHERE trip_id = $1 ORDER BY recorded_at DESC LIMIT $2`,
		tripID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []HistoryPoint{}
	for rows.Next() {
		var p HistoryPoint
		if err := rows.Scan(&p.Lat, &p.Lng, &p.SpeedKmh, &p.Delay, &p.RecordedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	// oldest first, so clients can draw the trail directly
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, rows.Err()
}

// raiseDelayLevel atomically records the highest delay threshold reached; returns true the first time a level is crossed.
var raiseScript = redis.NewScript(`
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
if tonumber(ARGV[1]) > cur then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', 86400)
  return 1
end
return 0`)

func (s *Store) RaiseDelayLevel(ctx context.Context, tripID string, level int) (bool, error) {
	n, err := raiseScript.Run(ctx, s.rdb, []string{fmt.Sprintf("tracking:delaylevel:%s", tripID)}, level).Int()
	return n == 1, err
}

func (s *Store) Prune(ctx context.Context, olderThan time.Duration) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM positions WHERE recorded_at < $1`, time.Now().Add(-olderThan))
	return tag.RowsAffected(), err
}
