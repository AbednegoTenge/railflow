package main

import (
	"os"
	"strconv"
	"time"
)

type Config struct {
	Port              string
	DatabaseURL       string
	RedisURL          string
	RabbitURL         string
	CatalogURL        string
	InternalToken     string
	MigrateOnStart    bool
	ShutdownDelay     time.Duration
	PositionRetention time.Duration
	DelayThresholds   []int
	OTLPEndpoint      string
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getint(key string, fallback int) int {
	if v, err := strconv.Atoi(os.Getenv(key)); err == nil {
		return v
	}
	return fallback
}

func loadConfig() Config {
	return Config{
		Port:              getenv("PORT", "3007"),
		DatabaseURL:       getenv("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/tracking_db"),
		RedisURL:          getenv("REDIS_URL", "redis://localhost:6379"),
		RabbitURL:         getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/"),
		CatalogURL:        getenv("CATALOG_SERVICE_URL", "http://localhost:3002"),
		InternalToken:     os.Getenv("INTERNAL_TOKEN"),
		MigrateOnStart:    getenv("MIGRATE_ON_START", "false") == "true",
		ShutdownDelay:     time.Duration(getint("SHUTDOWN_DELAY_MS", 3000)) * time.Millisecond,
		PositionRetention: time.Duration(getint("POSITION_RETENTION_HOURS", 48)) * time.Hour,
		DelayThresholds:   []int{5, 15, 30, 60},
		OTLPEndpoint:      os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"),
	}
}
