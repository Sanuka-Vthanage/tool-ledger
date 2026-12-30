# ToolLedger

Sales, rentals and stock for a single hardware shop that sells and rents construction tools. Two departments (sales and rental) share one system.

- **Backend** (`backend/`): Flask JSON API, PostgreSQL, SQLAlchemy, Flask-Migrate, Flask-Login
- **Frontend** (`frontend/`): React, Vite, TypeScript, Tailwind, shadcn/ui

The browser talks to one address. Vite (development) or nginx (production) passes `/api` on to Flask.

## Run it locally

You need Docker, Python 3.12, Node 24, pnpm 9 and GNU Make.

```
make dev
```

This creates `.env`, installs packages, starts PostgreSQL in Docker, applies migrations, and runs the backend and frontend directly on your PC, so both refresh when you save a file. Open http://localhost:5173 and create the owner account. Ctrl+C stops both servers; the database keeps running until `make down`.

| Command | Does |
|---|---|
| `make dev` | Everything above |
| `make up` / `make down` | Start / stop the database, keeping its data |
| `make migrate` | Apply database migrations |
| `make seed` | Fill an empty development database with mock data. Create your owner account first |
| `make logs` | Follow the database log |
| `make test` | Backend and frontend tests |
| `make lint` | Ruff, ESLint and type checks |
| `make check` | Lint, tests and a production build |
| `make e2e` | Migration and browser tests on a throwaway database. First time: `pnpm --dir frontend exec playwright install chromium` |
| `make prod` / `make prod-down` | Run / stop the whole stack in Docker, on http://localhost:8080 |

## Production

`docker-compose.prod.yml` runs PostgreSQL, the API (gunicorn) and nginx with the built frontend. It has its own database volume, separate from development.

- Set a strong `SECRET_KEY` and `POSTGRES_PASSWORD` in `.env`. The API refuses to start with the example key.
- Put HTTPS in front of it: the sign-in cookie is only sent over HTTPS. To try `make prod` over plain http, set `COOKIE_SECURE=0`.
- `SHOP_NAME`, `SHOP_ADDRESS` and `SHOP_PHONE` are printed on invoices.

## Roles

- `owner`: everything, including staff accounts and voiding
- `cashier`: customers and sales
- `rental_clerk`: customers and rentals
- `storekeeper`: stock; sees customer names only

Everyone can see the dashboard and the inventory.

## Business rules

- Money uses `Decimal` / `Numeric(12,2)` only. The API sends it as text, such as `"1500.00"`.
- Times are stored in UTC and shown in shop time (Asia/Colombo).
- Every stock change creates a `stock_movements` row (`app/services/inventory.py`).
- Every transaction has a department: `sales` or `rental`.
- Rent is the cheapest mix of day, week and month rates, charged when tools are returned.
- A deposit is held for the customer. It is not income until it is put towards the bill, and what is left is given back once every tool is returned.
- A credit sale needs a customer. Payments on it are recorded later on the sale.

## Layout

- `backend/app/api/`: routes under `/api/v1`, kept thin
- `backend/app/services/`: business logic
- `backend/app/models/`, `backend/migrations/`: database
- `backend/tests/`: pytest
- `frontend/src/features/`: one folder per screen area
- `frontend/src/components/ui/`: shadcn components; `components/app/`: shared parts built on them
- `frontend/e2e/`: Playwright tests
