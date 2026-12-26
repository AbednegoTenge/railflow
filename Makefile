COMPOSE = docker compose -f deploy/docker-compose.yml
COMPOSE_OBS = $(COMPOSE) -f deploy/docker-compose.observability.yml

.PHONY: help keys up up-obs down clean logs ps build smoke

help: ## Show this help
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

keys: ## Generate local secrets into deploy/.env (once)
	./scripts/generate-keys.sh

build: keys ## Build all images
	$(COMPOSE) build

up: keys ## Build and start the whole stack
	$(COMPOSE) up -d --build

up-obs: keys ## Start the stack plus Prometheus, Grafana and Jaeger
	OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318 $(COMPOSE_OBS) up -d --build

down: ## Stop the stack (keeps data)
	$(COMPOSE_OBS) down

clean: ## Stop the stack and delete all data
	$(COMPOSE_OBS) down -v

logs: ## Follow logs (make logs s=booking-service)
	$(COMPOSE) logs -f $(s)

ps: ## Show container status
	$(COMPOSE) ps -a

smoke: ## Run the end-to-end smoke test against the gateway
	./scripts/smoke-test.sh
