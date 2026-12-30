# ToolLedger

Sales, rentals and stock management for a single hardware shop that sells and rents construction tools. Two departments, sales and rental, share one system.

| Part | Built with |
|---|---|
| Backend (`backend/`) | Flask JSON API, SQLAlchemy, Flask-Migrate, Flask-Login |
| Frontend (`frontend/`) | React, Vite, TypeScript, Tailwind CSS, shadcn/ui |
| Database | PostgreSQL 16, in Docker |
| Backups | Nightly copy to Google Drive (optional) |

The browser talks to one address. Vite (development) or nginx (production) passes `/api` on to Flask.

## Contents

1. [Requirements](#requirements)
2. [Install Make](#install-make)
3. [Set up and run](#set-up-and-run)
4. [Load mock data](#load-mock-data)
5. [Make commands](#make-commands)
6. [Environment variables](#environment-variables)
7. [Google Drive backups](#google-drive-backups)
8. [Production](#production)
9. [Troubleshooting](#troubleshooting)
10. Reference: [roles](#roles), [security](#sign-in-and-security), [messages](#messages-to-the-user), [business rules](#business-rules), [project layout](#project-layout)

## Requirements

| Tool | Version | Check with |
|---|---|---|
| [Git](https://git-scm.com/downloads) | any recent | `git --version` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/), or Docker Engine with Compose | any recent | `docker compose version` |
| [Python](https://www.python.org/downloads/) | 3.12 | `python --version` (`python3` on macOS and Linux) |
| [Node.js](https://nodejs.org/) | 24 | `node --version` |
| [pnpm](https://pnpm.io/installation) | 9 | `pnpm --version` |
| GNU Make | 3.81 or later | `make --version` |

With Node.js installed, `npm install -g pnpm@9` installs pnpm.

## Install Make

Make runs the project's commands, which are defined in the [Makefile](Makefile). If `make --version` prints a version, skip this section.

**Windows** (PowerShell):

```powershell
winget install ezwinports.make
```

With Chocolatey, use `choco install make`; with Scoop, `scoop install make`.

**macOS**:

```sh
xcode-select --install
```

**Ubuntu or Debian**:

```sh
sudo apt update && sudo apt install make
```

Open a new terminal afterwards and run `make --version`. The commands work in PowerShell, Command Prompt, Git Bash and any Unix shell.

## Set up and run

1. Clone the repository and open its folder:

   ```sh
   git clone git@github.com:Sanuka-Vthanage/tool-ledger.git
   cd tool-ledger
   ```

2. Start Docker Desktop and wait until it is running.

3. Start the application:

   ```sh
   make dev
   ```

   The first run takes a few minutes, because it downloads the packages and the database image.

4. Open <http://localhost:5173> and create the owner account. The setup page appears only while there is no owner.

`make dev` does the following, and skips what is already done:

1. Creates `.env` from `.env.example`, with a random `SECRET_KEY`. An existing `.env` is never changed.
2. Installs the Python packages in `backend/.venv` and the Node packages in `frontend/node_modules`.
3. Starts PostgreSQL in Docker and applies the database migrations.
4. Runs three processes in one terminal: the API on port 5000, the frontend on port 5173, and the backup worker. The API and the frontend reload when a file is saved.

Press Ctrl+C to stop those processes. The database keeps running until `make down`, and its data is kept either way.

After pulling new changes, run `make dev` again: it installs new packages and applies new migrations.

## Create the admin account

```sh
make admin
```

This creates an owner account with full access, username `admin` and password `admin@1234`. It works on a new database and on one already in use, and leaves other accounts and all records as they are. If `admin` already exists, its password is reset and it is made an active owner again.

The password is public, so the command refuses to run on a production database.

## Load mock data

Mock data fills the application with about eight weeks of realistic activity: items, customers, sales, and rentals that are out, overdue, returned and paid.

1. Run `make dev`. You do not need to create an owner account first.
2. In a second terminal, run:

   ```sh
   make seed
   ```

3. Reload the page and sign in as `admin` with the password `admin@1234`.

This also runs the same step as `make admin`, and adds one demo account for each staff role. The staff accounts all use the password `demo-pass-1`:

| Username | Role |
|---|---|
| `demo-cashier` | Cashier |
| `demo-rentals` | Rental clerk |
| `demo-stock` | Storekeeper |

`make seed` refuses to run on a production database, on a database that already has records, or when a demo staff account already exists. To get only an admin account on such a database, run `make admin`.

To start again, reset the development database. **This permanently deletes everything in it:**

```sh
docker compose down -v
make dev
```

Then run `make seed` again.

## Make commands

Run these from the project folder, as `make <command>`. `make` on its own lists them. Each command first runs the ones it depends on, so `make seed`, for example, also starts the database and applies migrations.

**Every day**

| Command | What it does |
|---|---|
| `make dev` | Sets up what is missing, then runs the whole application with live reload |
| `make admin` | Creates the local `admin` account, or resets its password |
| `make seed` | Fills an empty development database with mock data |
| `make down` | Stops the database and keeps its data |

**Database**

| Command | What it does |
|---|---|
| `make up` | Starts only the database |
| `make migrate` | Applies the database migrations |
| `make logs` | Follows the database log |

**Checks**

| Command | What it does |
|---|---|
| `make lint` | Runs Ruff, ESLint and the TypeScript type check |
| `make test` | Runs the backend and frontend tests |
| `make check` | Runs `lint`, `test` and a production build. Use it before opening a pull request |
| `make e2e` | Runs the migration and browser tests on a throwaway database. Stop `make dev` first |

Before the first `make e2e`, install its browser: `pnpm --dir frontend exec playwright install chromium`.

**Setup** (`make dev` runs these itself)

| Command | What it does |
|---|---|
| `make env` | Creates `.env` if there is none |
| `make install` | Installs the backend and frontend packages |

**Production build**

| Command | What it does |
|---|---|
| `make prod` | Builds and runs everything in Docker, on <http://localhost:8080> |
| `make prod-down` | Stops it and keeps its data |

## Environment variables

Settings are kept in `.env` in the project folder. It is ignored by Git and must never be committed. Restart the application after a change.

| Variable | Purpose | Default |
|---|---|---|
| `SECRET_KEY` | Signs the session cookies | Random, made by `make dev` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Database name and sign-in | `toolledger` |
| `DATABASE_URL` | Database address in development. Must match the three above | Local database |
| `SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_PHONE` | Printed on invoices until the owner saves the shop details in Settings | Empty |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Turn on [Google Drive backups](#google-drive-backups) | Empty (off) |
| `BACKUP_HOUR` | Hour of the nightly backup, 0 to 23, in shop time (Asia/Colombo) | `22` |
| `PUBLIC_URL` | The address people open the application at | `http://localhost:5173` in development, `http://localhost:8080` with `make prod` |
| `WEB_PORT` | Port of the production build | `8080` |
| `COOKIE_SECURE` | `0` allows sign-in to the production build over plain HTTP. For local trials only | `1` |
| `TRUSTED_PROXIES` | Number of proxies in front of the API in production | `1` |

The database name and sign-in take effect only when the database is first created. Changing them later does not change an existing database.

## Google Drive backups

The owner links a Google Drive in the application, and the whole database is saved there every night at 22:00 shop time. A missed night is caught up when the application is running again. The newest 30 backups are kept, plus the first of each month for 12 months.

Backups are optional: without the setup below, everything else works.

> **Backups are not encrypted.** They hold customer details and password hashes. Use a Google account that only the owner can open, with 2-Step Verification turned on.

### 1. Create a Google Cloud project

1. Sign in to the [Google Cloud Console](https://console.cloud.google.com/).
2. Open the project list at the top of the page, choose **New project**, name it `ToolLedger` and create it.
3. Make sure the new project is selected for the steps that follow.

### 2. Turn on the Google Drive API

1. Go to **APIs & Services → Library**.
2. Search for **Google Drive API**, open it and choose **Enable**.

### 3. Set up the consent screen

This is the page Google shows the owner when they link their Drive.

1. Go to **Google Auth Platform → Branding** and choose **Get started**.
2. Enter `ToolLedger` as the app name, and a support email.
3. For the audience, choose **External**.
4. Enter a contact email, accept the policy and choose **Create**.
5. Go to **Data Access → Add or remove scopes**, add `https://www.googleapis.com/auth/drive.file` and save. This permission covers only files that ToolLedger creates, not the rest of the Drive.
6. Go to **Audience** and choose **Publish app**, so that the status is **In production**.

Do not skip the last step. While the status is **Testing**, Google ends the link after 7 days and backups stop.

### 4. Create the client ID and secret

1. Go to **Google Auth Platform → Clients** and choose **Create client**.
2. Choose **Web application** as the type and name it `ToolLedger`.
3. Under **Authorized redirect URIs**, add each address the application runs at:

   | Where | Redirect URI |
   |---|---|
   | Development (`make dev`) | `http://localhost:5173/api/v1/backups/google/callback` |
   | Local production build (`make prod`) | `http://localhost:8080/api/v1/backups/google/callback` |
   | Live site | `https://your-domain/api/v1/backups/google/callback` |

4. Choose **Create**, and copy the client ID and the client secret straight away. Google shows the full secret only once.

Google accepts HTTPS addresses and `localhost` only. An address such as `http://192.168.1.10` is refused. Without a domain, link the Drive once from a browser on the server itself, at its `localhost` address.

### 5. Add them to ToolLedger

1. Put both values in `.env`. If the lines are missing, add them:

   ```ini
   GOOGLE_CLIENT_ID=your-client-id
   GOOGLE_CLIENT_SECRET=your-client-secret
   ```

2. On a live site, also set its address: `PUBLIC_URL=https://your-domain`.
3. Restart: stop `make dev` with Ctrl+C and run it again, or run `make prod`.

### 6. Link the Drive

1. Open the application at the address in `PUBLIC_URL` (in development, <http://localhost:5173>) and sign in as the owner.
2. Go to **Settings → Backups** and choose **Connect Google Drive**.
3. Choose the Google account and allow access.

The first backup starts within a minute, in a folder named `ToolLedger Backups`. Settings shows the last backup, recent backups and any errors. **Back up now** makes one at any time.

Failed backups are shown only in Settings, so look there regularly. The reason is also in the log: the `backup` lines of `make dev`, or in production:

```sh
docker compose -f docker-compose.prod.yml logs backup
```

Backups are made by a separate process, `flask backup-worker`. `make dev` and the production `backup` service each start one. Never run more than one for the same database.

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

## Production

`docker-compose.prod.yml` runs PostgreSQL, the API (gunicorn), the backup worker, and nginx with the built frontend. It has its own database, separate from development.

To try it on your own PC, set `COOKIE_SECURE=0` in `.env`, run `make prod` and open <http://localhost:8080>.

Before going live:

- Set a strong `SECRET_KEY` and `POSTGRES_PASSWORD` before the first start. The API refuses to start with the example key.
- Put an HTTPS proxy in front, and keep `COOKIE_SECURE=1`: the sign-in cookie is only sent over HTTPS. Turn on HSTS in the proxy.
- With that proxy, set `TRUSTED_PROXIES=2`, so that sign-in limits see each visitor's own address. The proxy must add to `X-Forwarded-For`.
- Set `PUBLIC_URL` to the live address, and set up [Google Drive backups](#google-drive-backups).
- Create the owner account before others can reach the site: until then, anyone who opens it can.
- Never commit database dumps. They hold customer details and password hashes.

## Troubleshooting

| Problem | Solution |
|---|---|
| `make` is not recognized | [Install Make](#install-make), then open a new terminal |
| Cannot connect to the Docker daemon | Start Docker Desktop and wait until it is running |
| Port 5432 is already in use | Stop the other PostgreSQL on this PC, then run `make dev` again |
| Port 5000 or 5173 is already in use | Another `make dev` may still be running. Stop it, or the program using the port |
| Signing in does not work with `make prod` on plain HTTP | Set `COOKIE_SECURE=0` in `.env` and run `make prod` again. Never do this on a live site |
| "Google Drive is not set up on the server yet" | Add both Google values to `.env` and restart |
| Google shows `redirect_uri_mismatch` | The redirect URI in Google must match `PUBLIC_URL` exactly, followed by `/api/v1/backups/google/callback`. A change can take from 5 minutes to a few hours to apply |
| Google Drive has to be linked again every 7 days | Publish the app: [step 3](#3-set-up-the-consent-screen) |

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

## Project layout

| Folder | Contents |
|---|---|
| `backend/app/api/` | Routes under `/api/v1`, kept thin |
| `backend/app/services/` | Business logic |
| `backend/app/models/`, `backend/migrations/` | Database models and migrations |
| `backend/tests/` | Backend tests (pytest) |
| `frontend/src/features/` | One folder per screen area |
| `frontend/src/components/ui/` | shadcn/ui components |
| `frontend/src/components/app/` | Shared parts built on them |
| `frontend/e2e/` | Browser tests (Playwright) |
| `scripts/` | Helpers for `make env` and `make dev` |
