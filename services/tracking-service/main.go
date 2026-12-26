package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

type App struct {
	cfg          Config
	log          *slog.Logger
	pool         *pgxpool.Pool
	rdb          *redis.Client
	store        *Store
	catalog      *CatalogClient
	publisher    *Publisher
	hub          *Hub
	shuttingDown atomic.Bool
}

func main() {
	log := newLogger()
	cfg := loadConfig()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("invalid DATABASE_URL", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if len(os.Args) > 1 && os.Args[1] == "migrate" {
		if err := runMigrations(ctx, pool, log); err != nil {
			log.Error("migration failed", "err", err)
			os.Exit(1)
		}
		return
	}
	if cfg.MigrateOnStart {
		if err := runMigrations(ctx, pool, log); err != nil {
			log.Error("migration failed", "err", err)
			os.Exit(1)
		}
	}

	shutdownTracing, err := setupTracing(ctx, cfg.OTLPEndpoint)
	if err != nil {
		log.Warn("tracing disabled", "err", err)
	}

	redisOpts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		log.Error("invalid REDIS_URL", "err", err)
		os.Exit(1)
	}
	rdb := redis.NewClient(redisOpts)
	defer rdb.Close()

	app := &App{
		cfg: cfg, log: log, pool: pool, rdb: rdb,
		store:     &Store{rdb: rdb, pool: pool},
		catalog:   NewCatalogClient(cfg.CatalogURL, cfg.InternalToken, otelhttp.NewTransport(http.DefaultTransport)),
		publisher: NewPublisher(cfg.RabbitURL, log),
		hub:       NewHub(log),
	}
	defer app.publisher.Close()
	if err := app.publisher.Ready(); err != nil {
		log.Warn("rabbitmq not reachable yet, will retry on first publish", "err", err)
	}

	go app.hub.Run(ctx, rdb)
	go app.pruneLoop(ctx)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           otelhttp.NewHandler(withObservability(log, app.routes()), "tracking-service"),
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		log.Info("service started", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "err", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	log.Info("shutting down")
	app.shuttingDown.Store(true)
	time.Sleep(cfg.ShutdownDelay) // let the load balancer see /readyz fail first
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	srv.Shutdown(shutdownCtx)
	if shutdownTracing != nil {
		shutdownTracing(shutdownCtx)
	}
}

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /readyz", a.readyz)
	mux.Handle("GET /metrics", metricsHandler())

	mux.HandleFunc("GET /api/v1/tracking/live", a.live)
	mux.HandleFunc("GET /api/v1/tracking/trips/{tripId}", a.tripState)
	mux.HandleFunc("GET /api/v1/tracking/trips/{tripId}/history", a.tripHistory)
	mux.HandleFunc("POST /api/v1/internal/positions", a.ingest)
	mux.HandleFunc("GET /ws/tracking", a.hub.ServeWS(a.store))
	return a.requireInternalToken(mux)
}

func (a *App) requireInternalToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.cfg.InternalToken == "" || quietPaths[r.URL.Path] {
			next.ServeHTTP(w, r)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Internal-Token")), []byte(a.cfg.InternalToken)) != 1 {
			writeError(w, 401, "UNAUTHORIZED", "Missing or invalid internal token")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) readyz(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	checks := map[string]string{"postgres": "ok", "redis": "ok", "rabbitmq": "ok"}
	ready := !a.shuttingDown.Load()
	if err := a.pool.Ping(ctx); err != nil {
		checks["postgres"], ready = err.Error(), false
	}
	if err := a.rdb.Ping(ctx).Err(); err != nil {
		checks["redis"], ready = err.Error(), false
	}
	if err := a.publisher.Ready(); err != nil {
		checks["rabbitmq"], ready = err.Error(), false
	}
	status, code := "ready", 200
	if !ready {
		status, code = "not_ready", 503
	}
	writeJSON(w, code, map[string]any{"status": status, "shuttingDown": a.shuttingDown.Load(), "checks": checks})
}

type positionInput struct {
	TripID     string     `json:"tripId"`
	Lat        float64    `json:"lat"`
	Lng        float64    `json:"lng"`
	SpeedKmh   float64    `json:"speedKmh"`
	RecordedAt *time.Time `json:"recordedAt"`
}

// ingest receives a GPS fix from a train (or the simulator), works out progress and delay,
// stores it, pushes it to WebSocket clients and raises trip.delayed when thresholds are crossed.
func (a *App) ingest(w http.ResponseWriter, r *http.Request) {
	var in positionInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil || in.TripID == "" {
		writeError(w, 400, "VALIDATION_ERROR", "Send tripId, lat, lng and speedKmh")
		return
	}
	if in.Lat < -90 || in.Lat > 90 || in.Lng < -180 || in.Lng > 180 {
		writeError(w, 400, "VALIDATION_ERROR", "Coordinates out of range")
		return
	}
	at := time.Now().UTC()
	if in.RecordedAt != nil && time.Since(*in.RecordedAt) < 10*time.Minute {
		at = in.RecordedAt.UTC()
	}
	trip, err := a.catalog.Trip(r.Context(), in.TripID)
	if err != nil {
		a.log.Warn("could not load trip", "tripId", in.TripID, "err", err)
		writeError(w, 422, "UNKNOWN_TRIP", "Trip not found in catalog")
		return
	}
	if len(trip.Stops) < 2 {
		writeError(w, 422, "INVALID_TRIP", "Trip has no route")
		return
	}

	state := computeState(trip, in.Lat, in.Lng, in.SpeedKmh, at)
	if err := a.store.Save(r.Context(), state); err != nil {
		a.log.Error("could not save position", "err", err)
		writeError(w, 500, "INTERNAL_ERROR", "Could not save position")
		return
	}
	positionsReceived.Inc()
	a.checkDelay(r.Context(), trip, state)
	writeJSON(w, 202, state)
}

func (a *App) checkDelay(ctx context.Context, trip *Trip, st TrainState) {
	level := 0
	for _, t := range a.cfg.DelayThresholds {
		if st.DelayMinutes >= t {
			level = t
		}
	}
	if level == 0 || st.Status == "ARRIVED" {
		return
	}
	raised, err := a.store.RaiseDelayLevel(ctx, trip.ID, level)
	if err != nil || !raised {
		return
	}
	a.pool.Exec(ctx, `INSERT INTO trip_delays (trip_id, level_min, delay_min) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, trip.ID, level, st.DelayMinutes)
	err = a.publisher.Publish(ctx, "trip.delayed", map[string]any{
		"tripId": trip.ID, "delayMinutes": st.DelayMinutes, "reason": "Detected by live tracking", "source": "tracking",
		"routeName": trip.Route.Name, "trainName": trip.Train.Name, "departureAt": trip.DepartureAt,
		"nextStop": st.NextStop, "destinationEta": st.Destination.ETA,
	})
	if err != nil {
		a.log.Error("could not publish trip.delayed", "tripId", trip.ID, "err", err)
		return
	}
	delayEvents.WithLabelValues(strconv.Itoa(level)).Inc()
	a.log.Info("train delayed", "tripId", trip.ID, "delayMinutes", st.DelayMinutes, "thresholdMinutes", level)
}

func (a *App) live(w http.ResponseWriter, r *http.Request) {
	trains, err := a.store.Snapshot(r.Context(), "")
	if err != nil {
		writeError(w, 500, "INTERNAL_ERROR", "Could not load trains")
		return
	}
	writeJSON(w, 200, trains)
}

func (a *App) tripState(w http.ResponseWriter, r *http.Request) {
	st, err := a.store.Get(r.Context(), r.PathValue("tripId"))
	if err != nil {
		writeError(w, 500, "INTERNAL_ERROR", "Could not load train")
		return
	}
	if st == nil {
		writeError(w, 404, "NOT_FOUND", "No live position for this trip yet")
		return
	}
	writeJSON(w, 200, st)
}

func (a *App) tripHistory(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 2000 {
		limit = 500
	}
	pts, err := a.store.History(r.Context(), r.PathValue("tripId"), limit)
	if err != nil {
		writeError(w, 500, "INTERNAL_ERROR", "Could not load history")
		return
	}
	writeJSON(w, 200, pts)
}

func (a *App) pruneLoop(ctx context.Context) {
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if n, err := a.store.Prune(ctx, a.cfg.PositionRetention); err == nil && n > 0 {
				a.log.Info("pruned old positions", "rows", n)
			}
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": message}})
}
