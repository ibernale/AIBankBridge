.PHONY: dev test build lint clean docker-build docker-up docker-down migrate load-test help

DATABASE_URL ?= postgresql://bankbridge:bankbridge-dev-2024@localhost:5435/bankbridge

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

install: ## Install all dependencies
	npm ci

dev: ## Start all services for local development
	docker compose -f infrastructure/docker-compose.yml up -d postgres redis
	@echo "Waiting for PostgreSQL..."
	@sleep 3
	@echo "Starting mock banks..."
	npx tsx packages/mock-banks/src/start-all.ts &
	@sleep 5
	@echo "Starting runtime..."
	DATABASE_URL=$(DATABASE_URL) npx tsx packages/runtime/src/server.ts &
	@sleep 2
	@echo "Starting console..."
	npm run dev --workspace=console

test: ## Run all tests (259 tests)
	npx vitest run

test-watch: ## Run tests in watch mode
	npx vitest

test-coverage: ## Run tests with coverage report
	npx vitest run --coverage

build: ## Build all packages
	npm run build --workspaces --if-present

build-console: ## Build console for production
	npm run build --workspace=console

lint: ## Run linter + typecheck
	npx tsc --noEmit --project packages/security/tsconfig.json
	npx tsc --noEmit --project packages/discovery/tsconfig.json
	npx tsc --noEmit --project packages/monitoring/tsconfig.json

docker-build: ## Build Docker images
	docker build -f packages/runtime/Dockerfile -t bankbridge-runtime:latest .
	docker build -f console/Dockerfile -t bankbridge-console:latest .

docker-up: ## Start infrastructure (PostgreSQL + Redis)
	docker compose -f infrastructure/docker-compose.yml up -d postgres redis

docker-down: ## Stop all Docker services
	docker compose -f infrastructure/docker-compose.yml down

docker-all: ## Start all Docker services (infra + mock banks)
	docker compose -f infrastructure/docker-compose.yml up -d

migrate: ## Run database migrations
	PGPASSWORD=bankbridge-dev-2024 psql -h localhost -p 5435 -U bankbridge -d bankbridge -f infrastructure/migrations/001_initial_schema.sql
	PGPASSWORD=bankbridge-dev-2024 psql -h localhost -p 5435 -U bankbridge -d bankbridge -f infrastructure/migrations/002_agent_infrastructure.sql
	PGPASSWORD=bankbridge-dev-2024 psql -h localhost -p 5435 -U bankbridge -d bankbridge -f infrastructure/migrations/003_knowledge_base.sql
	@echo "All migrations applied"

load-test: ## Run k6 smoke test against local services (requires k6 installed)
	k6 run load-tests/scenarios/health-check.js

load-test-discovery: ## Run k6 discovery flow test
	k6 run load-tests/scenarios/discovery-flow.js

load-test-spike: ## Run k6 spike test (stress test)
	k6 run load-tests/scenarios/spike-test.js

clean: ## Remove build artifacts, coverage, and node_modules
	rm -rf dist coverage
	rm -rf packages/*/dist
	rm -rf console/dist
	@echo "Cleaned build artifacts"
