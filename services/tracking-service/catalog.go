package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

type Station struct {
	ID   string  `json:"id"`
	Code string  `json:"code"`
	Name string  `json:"name"`
	Lat  float64 `json:"lat"`
	Lng  float64 `json:"lng"`
}

type Stop struct {
	Seq                int       `json:"seq"`
	Station            Station   `json:"station"`
	MinutesFromOrigin  int       `json:"minutesFromOrigin"`
	KmFromOrigin       float64   `json:"kmFromOrigin"`
	ScheduledArrival   time.Time `json:"scheduledArrival"`
	ScheduledDeparture time.Time `json:"scheduledDeparture"`
}

type Trip struct {
	ID           string    `json:"id"`
	Status       string    `json:"status"`
	DelayMinutes int       `json:"delayMinutes"`
	DepartureAt  time.Time `json:"departureAt"`
	ArrivalAt    time.Time `json:"arrivalAt"`
	Route        struct {
		Code string `json:"code"`
		Name string `json:"name"`
	} `json:"route"`
	Train struct {
		Code string `json:"code"`
		Name string `json:"name"`
	} `json:"train"`
	Stops []Stop `json:"stops"`
}

// CatalogClient fetches trip schedules and caches them briefly; schedules rarely change mid-trip.
type CatalogClient struct {
	baseURL string
	token   string
	http    *http.Client
	mu      sync.Mutex
	cache   map[string]cachedTrip
}

type cachedTrip struct {
	trip    *Trip
	fetched time.Time
}

func NewCatalogClient(baseURL, token string, transport http.RoundTripper) *CatalogClient {
	return &CatalogClient{
		baseURL: baseURL,
		token:   token,
		http:    &http.Client{Timeout: 3 * time.Second, Transport: transport},
		cache:   map[string]cachedTrip{},
	}
}

func (c *CatalogClient) Trip(ctx context.Context, id string) (*Trip, error) {
	c.mu.Lock()
	if hit, ok := c.cache[id]; ok && time.Since(hit.fetched) < 2*time.Minute {
		c.mu.Unlock()
		return hit.trip, nil
	}
	c.mu.Unlock()

	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/api/v1/internal/trips/%s", c.baseURL, id), nil)
	req.Header.Set("X-Internal-Token", c.token)
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("catalog returned %d for trip %s", res.StatusCode, id)
	}
	var trip Trip
	if err := json.NewDecoder(res.Body).Decode(&trip); err != nil {
		return nil, err
	}
	c.mu.Lock()
	c.cache[id] = cachedTrip{trip: &trip, fetched: time.Now()}
	c.mu.Unlock()
	return &trip, nil
}
