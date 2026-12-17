SHELL := /bin/bash

ENV_FILE := $(if $(wildcard .env),.env,.env.example)
COMPOSE := docker compose --env-file $(ENV_FILE) -f infra/docker-compose.yml
PYTHON ?= python3

.DEFAULT_GOAL := help

.PHONY: help install dev-web dev-orchestrator build typecheck lint \
	test test-contracts test-orchestrator test-web db-init up verify smoke infra-deps infra-up infra-down \
	infra-ps infra-logs infra-config health

help: ## Show the available commands.
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-18s %s\n", $$1, $$2}'

install: ## Install the npm workspaces (apps/web, packages/contracts).
	npm install

dev-web: ## Run the Next.js app on http://127.0.0.1:3000.
	npm run dev:web

dev-orchestrator: ## Run the FastAPI orchestrator on http://127.0.0.1:8000 (requires MongoDB + Redis for /ready).
	PYTHONPATH=. LLM_MODE=replay $(PYTHON) -m uvicorn app.main:app --app-dir services/orchestrator --reload --host 127.0.0.1 --port 8000

build: ## Build the Next.js app.
	npm run build

typecheck: ## Typecheck packages/contracts and apps/web.
	npm run typecheck

lint: ## Lint apps/web (ESLint + Next core-web-vitals).
	npm run lint

test-contracts: ## Run the Python contract tests and the TS/Python parity check.
	$(PYTHON) -m unittest discover -s packages/contracts -p 'test_*.py' -v
	$(PYTHON) scripts/check_contract_parity.py

test-orchestrator: ## Run the orchestrator pytest suite (LLM_MODE=replay).
	cd services/orchestrator && LLM_MODE=replay PYTHONPATH=../..:. $(PYTHON) -m pytest -q

test-web: ## Run frontend contract/component tests (Vitest).
	npm run test

test: test-contracts test-orchestrator test-web ## Run every test suite.

db-init: ## Create MongoDB indexes and seed the specialist catalog (idempotent).
	PYTHONPATH=.:services/orchestrator $(PYTHON) -m app.db

infra-deps: ## Boot MongoDB and Redis only, detached.
	$(COMPOSE) up -d mongodb redis

infra-up: ## Build and boot web, orchestrator, MongoDB and Redis, detached.
	$(COMPOSE) up -d --build

infra-down: ## Stop the stack. Named volumes are kept.
	$(COMPOSE) down

infra-ps: ## Show service state, including healthcheck status.
	$(COMPOSE) ps

infra-logs: ## Follow logs for the whole stack.
	$(COMPOSE) logs -f

infra-config: ## Render and validate the resolved Compose configuration.
	$(COMPOSE) config

health: ## Probe MongoDB, Redis, orchestrator and web health endpoints.
	$(COMPOSE) exec -T mongodb mongosh --quiet --eval 'db.adminCommand({ ping: 1 })'
	$(COMPOSE) exec -T redis redis-cli ping
	curl -fsS http://127.0.0.1:$${ORCHESTRATOR_PORT:-8000}/healthz
	@echo
	curl -fsS http://127.0.0.1:$${WEB_PORT:-3000}/api/health
	@echo

up: ## One-command local startup: full stack via Docker Compose.
	@test -f .env || cp .env.example .env
	$(COMPOSE) up -d --build
	$(COMPOSE) ps

verify: ## Integrated verification against the running stack.
	$(PYTHON) scripts/verify_stack.py

smoke: ## End-to-end smoke test against the running stack (bash + curl + jq).
	./scripts/smoke-test.sh
