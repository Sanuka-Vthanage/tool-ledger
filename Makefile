# Shortcuts for development. Recipes must work in both sh and cmd.exe (make on Windows).
.DEFAULT_GOAL := help
.PHONY: help dev env install admin seed restore test e2e lint check build desktop installer

STAMP = node -e "require('fs').writeFileSync('$@', '')"

help:
	@echo make dev       - the app in the browser with live reload: http://localhost:5173
	@echo make desktop   - open the desktop app on this PC, with the development database
	@echo make installer - build the Windows installer for the shop, from .env.production
	@echo make admin     - create the admin account in the development database, or reset its password
	@echo make seed      - fill an empty development database with mock data
	@echo make restore   - put a backup into an empty database: make restore FILE=backup.json.gz
	@echo make test      - server and frontend tests
	@echo make e2e       - browser tests on a throwaway database
	@echo make lint      - linters and type checks
	@echo make check     - lint, test and a production build

dev: env install
	node scripts/dev.mjs

# Never overwrites an existing .env.
env:
	@node scripts/env.mjs

install: server/node_modules/.installed frontend/node_modules/.installed desktop/node_modules/.installed

%/node_modules/.installed: %/package.json %/pnpm-lock.yaml
	pnpm --dir $* install --frozen-lockfile
	$(STAMP)

admin: env install
	pnpm --dir server run admin

seed: env install
	pnpm --dir server run seed

# Into the shop's own database: make restore FILE=... ENV=.env.production
restore: export ENV_FILE := ../$(or $(ENV),.env)
restore: install
	pnpm --dir server run restore "$(FILE)"

test: install
	pnpm --dir server test
	pnpm --dir frontend test

e2e: install
	pnpm --dir frontend e2e

lint: install
	pnpm --dir server lint
	pnpm --dir frontend lint
	pnpm --dir desktop typecheck

build: install
	pnpm --dir server build
	pnpm --dir frontend build

check: lint test build

desktop: env build
	pnpm --dir desktop start

installer: build
	pnpm --dir desktop installer
