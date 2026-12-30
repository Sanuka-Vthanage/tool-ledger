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
- With that HTTPS proxy in front, set `TRUSTED_PROXIES=2`, so that sign-in limits see each visitor's own address. The proxy must add to `X-Forwarded-For`. Turn on HSTS there too.
- Create the owner account before others can reach a new install: until then, anyone who opens it can.
- Never commit database dumps. They hold customer details and password hashes.
- `SHOP_NAME`, `SHOP_ADDRESS` and `SHOP_PHONE` are printed on invoices until the owner saves the shop details on the settings page.

## Backups

The owner links a Google Drive under Settings, Backups. Every night at 22:00 shop time (`BACKUP_HOUR`) the whole database is saved to a `ToolLedger Backups` folder there. A missed night is caught up when the server is back. The newest 30 backups are kept, and the first of each month for 12 months.

**The files are not encrypted.** They hold customer details and password hashes, so use a Google account with 2-step verification that only the owner can open.

A separate process makes them, `flask backup-worker`: the `backup` service in production, started by `make dev` in development. Run exactly one. If backups fail, its log says why (`docker compose -f docker-compose.prod.yml logs backup`).

### Set up Google once

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Drive API**.
2. Set up the OAuth consent screen for external users and publish it (**In production**). While it is in "Testing", Google ends the link after 7 days. The only permission used is `drive.file`: files this app makes.
3. Create an OAuth client of type **Web application**. Add a redirect address for each place the app runs: `http://localhost:5173/api/v1/backups/google/callback` (development), `http://localhost:8080/api/v1/backups/google/callback` (`make prod`), and the same path on your domain.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. On a domain, set `PUBLIC_URL` too, such as `https://shop.example.com`. Restart the app.
5. Open the app at exactly that address, and connect under Settings, Backups.

Google accepts only HTTPS domains and `localhost`, not addresses like `http://192.168.1.10`. Without a domain, connect once from a browser on the server itself.

### Restore a backup

This replaces everything in the production database. Download the file from Google Drive as `restore.dump`, then, in the project folder:

```
docker compose -f docker-compose.prod.yml up -d --wait db
docker compose -f docker-compose.prod.yml stop frontend backend backup
docker compose -f docker-compose.prod.yml cp restore.dump db:/tmp/restore.dump
docker compose -f docker-compose.prod.yml exec db sh -c 'dropdb --if-exists --force -U $POSTGRES_USER $POSTGRES_DB && createdb -U $POSTGRES_USER $POSTGRES_DB && pg_restore --no-owner --exit-on-error -U $POSTGRES_USER -d $POSTGRES_DB /tmp/restore.dump && rm /tmp/restore.dump'
make prod
```

Newer migrations are applied on start. Everyone has to sign in again, and Google Drive has to be connected again: neither sessions nor the key to the Drive are in a backup. Try a restore now and then: a backup is only proven once it has been restored.

## Roles

- `owner`: everything, including staff accounts and voiding
- `cashier`: customers and sales
- `rental_clerk`: customers and rentals
- `storekeeper`: stock; sees customer names only

Everyone can see the dashboard and the inventory.

## Sign-in and security

- A session ends after 2 hours without use, and 12 hours after signing in at the latest (`backend/config.py`). Sessions are kept in the database, so signing out, a new password or a deactivated account ends them at once.
- 5 wrong passwords for one account from one address, or 30 from one address, block sign-in there for up to 15 minutes.
- Rentals, sales, customers and items have a random `public_id`, which is their `id` in addresses and in the API. The numeric ids stay in the database.
- nginx sends a Content-Security-Policy: scripts must be files of the app, never inline.

## Messages to the user

- Something worked: a success toast.
- The input was refused (400): beside the field or at the top of the form, no toast.
- Anything else went wrong: an error toast, sent from `frontend/src/app/providers.tsx`. A mutation can choose with `meta: { errors: "toast" | "inline" }`.
- A page or a picker could not load: the reason where the data would be, with "Try again".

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
