# AGENTS.md

`backend/` is a Flask JSON API; `frontend/` is React + Vite + TypeScript + shadcn/ui.

## Commands (from the repo root)
- Run locally: `make dev`
- Tests: `make test` (backend only, from `backend/`: `.venv/Scripts/python -m pytest -q`)
- Lint and types: `make lint`
- Everything plus a build: `make check`
- Migration and browser tests: `make e2e`

## Notes
- Run tests before committing service logic changes.
- Keep business logic in `backend/app/services/`; routes in `backend/app/api/` only parse, call a service and serialize.
- Use Decimal/Numeric(12,2) for money; in the frontend use cents through `src/lib/money.ts`, never floats.
- Requests that change data need the `X-Requested-With: ToolLedger` header; `src/lib/api.ts` adds it.
- Show and send times through `src/lib/dates.ts` (shop time, Asia/Colombo).
- Never point `test_migration_postgres.py` or `tests/e2e_server.py` at the development database: they drop everything in it.
- Makefile recipes must work in both sh and cmd.exe.
