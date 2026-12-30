# Shortcuts for local development. Recipes must work in both sh and cmd.exe (make on Windows).
.DEFAULT_GOAL := help
.PHONY: help dev env install up down logs migrate admin seed test e2e lint check prod prod-down

ifeq ($(OS),Windows_NT)
PYTHON := python
VENV_PY := .venv/Scripts/python.exe
else
PYTHON := python3
VENV_PY := .venv/bin/python
endif

BACKEND := cd backend && "$(VENV_PY)"
STAMP := -c "import pathlib, sys; pathlib.Path(sys.argv[1]).touch()"

help:
	@echo make dev       - database in Docker, backend and frontend here with live reload: http://localhost:5173
	@echo make up        - start only the database
	@echo make down      - stop the database and keep its data
	@echo make logs      - follow the database log
	@echo make migrate   - apply database migrations
	@echo make admin     - create the local admin account, or reset its password
	@echo make seed      - fill an empty database with mock data
	@echo make test      - backend and frontend tests
	@echo make e2e       - migration tests and browser tests on a throwaway database
	@echo make lint      - linters and type checks
	@echo make check     - lint, test and a production build
	@echo make prod      - build and run everything in Docker: http://localhost:8080
	@echo make prod-down - stop the production containers and keep their data

dev: env install up migrate
	node scripts/dev.mjs

# Creates .env with a random SECRET_KEY; never overwrites an existing one.
env:
	@node scripts/env.mjs

install: backend/.venv/.installed frontend/node_modules/.installed

backend/.venv/.installed: backend/requirements.txt
	$(PYTHON) -m venv backend/.venv
	$(BACKEND) -m pip install --quiet --disable-pip-version-check -r requirements.txt
	$(BACKEND) $(STAMP) .venv/.installed

frontend/node_modules/.installed: frontend/package.json frontend/pnpm-lock.yaml
	pnpm --dir frontend install --frozen-lockfile
	$(PYTHON) $(STAMP) frontend/node_modules/.installed

up: env
	docker compose up -d --wait db

down:
	docker compose down

logs:
	docker compose logs -f db

migrate: install up
	$(BACKEND) -m flask --app wsgi:app db upgrade

admin: migrate
	$(BACKEND) dev_admin.py

seed: migrate
	$(BACKEND) seed.py

test: install
	$(BACKEND) -m pytest -q
	pnpm --dir frontend test

# Exported rather than set inline: cmd.exe has no VAR=value prefix. The database is in memory on its own port.
e2e: export MIGRATION_TEST_DATABASE_URL := postgresql+psycopg2://test:test@localhost:55432/toolledger_test
e2e: install
	docker compose --profile test up -d --wait db-test
	$(BACKEND) -m pytest -q tests/test_migration_postgres.py
	pnpm --dir frontend e2e
	docker compose --profile test rm -sf db-test

lint: install
	$(BACKEND) -m ruff check .
	pnpm --dir frontend lint

check: lint test
	pnpm --dir frontend build

prod: env
	docker compose -f docker-compose.prod.yml up -d --build --wait

prod-down:
	docker compose -f docker-compose.prod.yml down
