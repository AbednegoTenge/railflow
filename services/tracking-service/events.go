package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"crypto/rand"
	"fmt"

	amqp "github.com/rabbitmq/amqp091-go"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

const exchange = "rail.events"

// Publisher sends events to RabbitMQ with publisher confirms and reconnects on failure.
// Tracking events are derived from a continuous stream, so a lost event is re-detected on
// the next position update; that is why this service does not need a transactional outbox.
type Publisher struct {
	url  string
	log  *slog.Logger
	mu   sync.Mutex
	ch   *amqp.Channel
	conn *amqp.Connection
}

func NewPublisher(url string, log *slog.Logger) *Publisher {
	return &Publisher{url: url, log: log}
}

func (p *Publisher) connect() error {
	conn, err := amqp.Dial(p.url)
	if err != nil {
		return err
	}
	ch, err := conn.Channel()
	if err != nil {
		conn.Close()
		return err
	}
	if err := ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err != nil {
		conn.Close()
		return err
	}
	if err := ch.Confirm(false); err != nil {
		conn.Close()
		return err
	}
	p.conn, p.ch = conn, ch
	p.log.Info("connected to rabbitmq")
	return nil
}

func (p *Publisher) Ready() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.ch == nil || p.ch.IsClosed() {
		if err := p.connect(); err != nil {
			return err
		}
	}
	return nil
}

func uuid() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func (p *Publisher) Publish(ctx context.Context, eventType string, data any) error {
	if err := p.Ready(); err != nil {
		return err
	}
	carrier := propagation.MapCarrier{}
	otel.GetTextMapPropagator().Inject(ctx, carrier)
	envelope := map[string]any{
		"id": uuid(), "type": eventType, "occurredAt": time.Now().UTC().Format(time.RFC3339Nano),
		"source": serviceName, "traceparent": carrier.Get("traceparent"), "data": data,
	}
	body, _ := json.Marshal(envelope)

	p.mu.Lock()
	defer p.mu.Unlock()
	conf, err := p.ch.PublishWithDeferredConfirmWithContext(ctx, exchange, eventType, false, false, amqp.Publishing{
		ContentType: "application/json", DeliveryMode: amqp.Persistent, MessageId: envelope["id"].(string), Type: eventType, Body: body,
	})
	if err != nil {
		p.ch = nil
		return err
	}
	if ok, err := conf.WaitContext(ctx); err != nil || !ok {
		return errors.Join(errors.New("broker did not confirm publish"), err)
	}
	return nil
}

func (p *Publisher) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.conn != nil {
		p.conn.Close()
	}
}
