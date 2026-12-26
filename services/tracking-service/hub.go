package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/redis/go-redis/v9"
)

const updatesChannel = "tracking:updates"

// Hub fans position updates out to WebSocket clients. Updates arrive through Redis pub/sub,
// so a client connected to any replica sees trains reported to every replica.
type Hub struct {
	log     *slog.Logger
	mu      sync.RWMutex
	clients map[*client]struct{}
}

type client struct {
	tripID string // empty = all trains
	send   chan []byte
}

func NewHub(log *slog.Logger) *Hub {
	return &Hub{log: log, clients: map[*client]struct{}{}}
}

func (h *Hub) Run(ctx context.Context, rdb *redis.Client) {
	for ctx.Err() == nil {
		sub := rdb.Subscribe(ctx, updatesChannel)
		ch := sub.Channel()
		for msg := range ch {
			var peek struct {
				TripID string `json:"tripId"`
			}
			if json.Unmarshal([]byte(msg.Payload), &peek) == nil {
				h.broadcast(peek.TripID, []byte(msg.Payload))
			}
		}
		sub.Close()
		if ctx.Err() == nil {
			h.log.Warn("redis subscription dropped, resubscribing")
			time.Sleep(time.Second)
		}
	}
}

func (h *Hub) broadcast(tripID string, payload []byte) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		if c.tripID != "" && c.tripID != tripID {
			continue
		}
		select {
		case c.send <- payload:
		default: // slow client: drop this update rather than block everyone
		}
	}
}

func (h *Hub) add(c *client) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	wsClients.Inc()
}

func (h *Hub) remove(c *client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
	wsClients.Dec()
}

// ServeWS handles /ws/tracking?tripId=... It first sends a snapshot, then live updates.
func (h *Hub) ServeWS(store *Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // origin checks happen at the gateway
		if err != nil {
			return
		}
		defer conn.CloseNow()

		c := &client{tripID: r.URL.Query().Get("tripId"), send: make(chan []byte, 64)}
		h.add(c)
		defer h.remove(c)

		ctx := conn.CloseRead(r.Context()) // we never expect messages from the client
		snapshot, err := store.Snapshot(ctx, c.tripID)
		if err == nil {
			msg, _ := json.Marshal(map[string]any{"type": "snapshot", "trains": snapshot})
			if writeWithTimeout(ctx, conn, msg) != nil {
				return
			}
		}

		ping := time.NewTicker(25 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case payload := <-c.send:
				msg := append([]byte(`{"type":"update","train":`), append(payload, '}')...)
				if writeWithTimeout(ctx, conn, msg) != nil {
					return
				}
			case <-ping.C:
				pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
				err := conn.Ping(pctx)
				cancel()
				if err != nil {
					return
				}
			}
		}
	}
}

func writeWithTimeout(ctx context.Context, conn *websocket.Conn, msg []byte) error {
	wctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return conn.Write(wctx, websocket.MessageText, msg)
}
