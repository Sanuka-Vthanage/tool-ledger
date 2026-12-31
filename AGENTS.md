# AGENTS.md

ToolLedger is a Windows desktop app. `server/` is a JSON API (Node.js, TypeScript, Fastify, MongoDB); `frontend/` is React + Vite + TypeScript + shadcn/ui; `desktop/` is the Electron shell that runs both on the user's PC.

## Commands (from the repo root)
- Run locally: `make dev` (in the browser), `make desktop` (in Electron)
- Tests: `make test`
- Lint and types: `make lint`
- Everything plus a build: `make check`
- Browser tests: `make e2e`

## Notes
- Run tests before committing service logic changes.
- Keep business logic in `server/src/services/`; routes in `server/src/api/` only read input, call a service and serialize.
- Every change to shop data goes through `store.write()`. Its callback can run more than once, so it must only touch the `tx`: no network calls, no other writes.
- Rentals and sales store their totals (`paid`, `balance`, `status`…). Change them only through the functions that sync them.
- Raise `DATA_VERSION` in `server/src/db/store.ts` when older installed apps would misread new data.
- The database is over the internet: read in batches, never one query per record.
- Money is whole cents in a `bigint` on the server (`src/money.ts`); in the frontend use `src/lib/money.ts`. Never floats.
- Requests that change data need the `X-Requested-With: ToolLedger` header; `src/lib/api.ts` adds it.
- Show and send times through `src/lib/dates.ts` (shop time, Asia/Colombo).
- Tests use a throwaway MongoDB on this PC, never the address in `.env`.
- This repository is public and the installer holds the database password: never commit, upload or release anything from `desktop/release/`.
- Makefile recipes must work in both sh and cmd.exe.
