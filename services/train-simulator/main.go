// train-simulator pretends to be the GPS units on every running train.
// Each tick it asks catalog-service for active trips, works out where each train should be
// (following the timetable, dwell times and a per-trip random delay) and posts the position
// to tracking-service, exactly like real hardware would.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"log/slog"
	"math"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

type Station struct {
	Code string  `json:"code"`
	Lat  float64 `json:"lat"`
	Lng  float64 `json:"lng"`
}

type Stop struct {
	Seq                int       `json:"seq"`
	Station            Station   `json:"station"`
	KmFromOrigin       float64   `json:"kmFromOrigin"`
	ScheduledArrival   time.Time `json:"scheduledArrival"`
	ScheduledDeparture time.Time `json:"scheduledDeparture"`
}

type Trip struct {
	ID           string    `json:"id"`
	Status       string    `json:"status"`
	DelayMinutes int       `json:"delayMinutes"`
	DepartureAt  time.Time `json:"departureAt"`
	Stops        []Stop    `json:"stops"`
}

type config struct {
	port, catalogURL, trackingURL, token string
	tick                                 time.Duration
	maxRandomDelay                       int
	lateTripPercent                      int
}

var (
	registry = prometheus.NewRegistry()
	sent     = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "simulator_positions_sent_total", Help: "Positions posted to tracking-service"}, []string{"result"})
	running  = prometheus.NewGauge(prometheus.GaugeOpts{Name: "simulator_trains_running", Help: "Trains currently being simulated"})
)

func init() {
	prometheus.WrapRegistererWith(prometheus.Labels{"service": "train-simulator"}, registry).MustRegister(
		collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}), sent, running)
}

func getenv(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

func getint(k string, d int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil {
		return v
	}
	return d
}

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.MessageKey {
				a.Key = "message"
			}
			if a.Key == slog.LevelKey {
				a.Value = slog.StringValue(map[string]string{"DEBUG": "debug", "INFO": "info", "WARN": "warn", "ERROR": "error"}[a.Value.String()])
			}
			return a
		},
	})).With("service", "train-simulator")

	cfg := config{
		port:            getenv("PORT", "3008"),
		catalogURL:      getenv("CATALOG_SERVICE_URL", "http://localhost:3002"),
		trackingURL:     getenv("TRACKING_SERVICE_URL", "http://localhost:3007"),
		token:           os.Getenv("INTERNAL_TOKEN"),
		tick:            time.Duration(getint("TICK_SECONDS", 5)) * time.Second,
		maxRandomDelay:  getint("MAX_RANDOM_DELAY_MINUTES", 25),
		lateTripPercent: getint("LATE_TRIP_PERCENT", 40),
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	var lastTickOK atomic.Int64
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{"status":"ok"}`)) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, _ *http.Request) {
		if time.Since(time.Unix(lastTickOK.Load(), 0)) > 3*cfg.tick+30*time.Second {
			w.WriteHeader(503)
			w.Write([]byte(`{"status":"not_ready","checks":{"catalog":"no successful tick recently"}}`))
			return
		}
		w.Write([]byte(`{"status":"ready"}`))
	})
	mux.Handle("GET /metrics", promhttp.HandlerFor(registry, promhttp.HandlerOpts{}))
	srv := &http.Server{Addr: ":" + cfg.port, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go srv.ListenAndServe()
	log.Info("simulator started", "port", cfg.port, "tickSeconds", cfg.tick.Seconds())

	client := &http.Client{Timeout: 5 * time.Second}
	lastTickOK.Store(time.Now().Unix())
	ticker := time.NewTicker(cfg.tick)
	defer ticker.Stop()
	for {
		if err := tick(ctx, client, cfg, log); err != nil {
			log.Warn("tick failed", "err", err)
		} else {
			lastTickOK.Store(time.Now().Unix())
		}
		select {
		case <-ctx.Done():
			log.Info("shutting down")
			sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			srv.Shutdown(sctx)
			return
		case <-ticker.C:
		}
	}
}

func tick(ctx context.Context, client *http.Client, cfg config, log *slog.Logger) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, cfg.catalogURL+"/api/v1/internal/trips/active?windowMinutes=20", nil)
	req.Header.Set("X-Internal-Token", cfg.token)
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("catalog returned %d", res.StatusCode)
	}
	var trips []Trip
	if err := json.NewDecoder(res.Body).Decode(&trips); err != nil {
		return err
	}

	now := time.Now()
	count := 0
	for _, trip := range trips {
		if len(trip.Stops) < 2 || trip.Status != "SCHEDULED" {
			continue
		}
		delay := time.Duration(trip.DelayMinutes+randomDelay(trip.ID, cfg)) * time.Minute
		lat, lng, speed, ok := position(trip, now.Add(-delay))
		if !ok {
			continue
		}
		// GPS noise of a few metres
		lat += (rand.Float64() - 0.5) * 0.0002
		lng += (rand.Float64() - 0.5) * 0.0002
		body, _ := json.Marshal(map[string]any{"tripId": trip.ID, "lat": lat, "lng": lng, "speedKmh": speed, "recordedAt": now.UTC()})
		preq, _ := http.NewRequestWithContext(ctx, http.MethodPost, cfg.trackingURL+"/api/v1/internal/positions", bytes.NewReader(body))
		preq.Header.Set("Content-Type", "application/json")
		preq.Header.Set("X-Internal-Token", cfg.token)
		pres, err := client.Do(preq)
		if err != nil {
			sent.WithLabelValues("error").Inc()
			log.Warn("could not post position", "tripId", trip.ID, "err", err)
			continue
		}
		pres.Body.Close()
		if pres.StatusCode >= 300 {
			sent.WithLabelValues("rejected").Inc()
			continue
		}
		sent.WithLabelValues("ok").Inc()
		count++
	}
	running.Set(float64(count))
	return nil
}

// randomDelay gives each trip a stable delay derived from its ID, so it does not jump between ticks.
// The delay builds up gradually over the first part of the journey.
func randomDelay(tripID string, cfg config) int {
	h := fnv.New32a()
	h.Write([]byte(tripID))
	v := h.Sum32()
	if int(v%100) >= cfg.lateTripPercent || cfg.maxRandomDelay <= 0 {
		return 0
	}
	return int((v/100)%uint32(cfg.maxRandomDelay)) + 1
}

// position returns where the train is at time t according to the timetable.
// ok is false before 15 minutes ahead of departure and 10 minutes after arrival.
func position(trip Trip, t time.Time) (lat, lng, speed float64, ok bool) {
	stops := trip.Stops
	first, last := stops[0], stops[len(stops)-1]
	if t.Before(first.ScheduledDeparture.Add(-15*time.Minute)) || t.After(last.ScheduledArrival.Add(10*time.Minute)) {
		return 0, 0, 0, false
	}
	if t.Before(first.ScheduledDeparture) {
		return first.Station.Lat, first.Station.Lng, 0, true
	}
	for i := 0; i < len(stops)-1; i++ {
		a, b := stops[i], stops[i+1]
		if t.Before(a.ScheduledDeparture) { // dwelling at station a
			return a.Station.Lat, a.Station.Lng, 0, true
		}
		if t.Before(b.ScheduledArrival) {
			leg := b.ScheduledArrival.Sub(a.ScheduledDeparture)
			f := float64(t.Sub(a.ScheduledDeparture)) / float64(leg)
			// ease in and out so trains accelerate and brake near stations
			eased := (1 - math.Cos(f*math.Pi)) / 2
			lat = a.Station.Lat + eased*(b.Station.Lat-a.Station.Lat)
			lng = a.Station.Lng + eased*(b.Station.Lng-a.Station.Lng)
			avg := (b.KmFromOrigin - a.KmFromOrigin) / leg.Hours()
			speed = math.Round(avg*math.Pi/2*math.Sin(f*math.Pi)*10) / 10
			return lat, lng, speed, true
		}
	}
	return last.Station.Lat, last.Station.Lng, 0, true
}
