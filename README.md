# ToolLedger

Accounts/management web app for a single hardware shop that sells and rents construction tools. Two departments (sales, rental) share one system.

## Stack
- Flask (app factory + blueprints)
- PostgreSQL + SQLAlchemy + Flask-Migrate
- Flask-Login
- Jinja + Bootstrap 5
- Docker Compose

## Quick start (Docker)
1. Copy env: `Copy-Item .env.example .env` (PowerShell) and set `SECRET_KEY`.
2. Start: `docker compose up --build`
3. Open `http://localhost:5000`
4. On first run, create the owner account at `/setup`.

## Local (without Docker)
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:DATABASE_URL="postgresql+psycopg2://toolledger:toolledger@localhost:5432/toolledger"
flask --app wsgi:app db upgrade
flask --app wsgi:app run
```

## Roles
- `owner`: full access
- `cashier`: customers + sales
- `rental_clerk`: customers + rentals
- `storekeeper`: inventory / stock adjustments

## Business rules (MVP defaults)
- Money uses `Decimal` / `Numeric(12,2)` only.
- Every stock change creates a `stock_movements` row (via `app/services/inventory.apply_stock_movement`).
- Every transaction has a department: `sales` or `rental`.
- Rentals: `Active -> Returned -> Paid` (pay-on-return).
- Rental charge = best day/week/month tier combo for duration + late fee (`late_days * daily_rate * qty`) + damage fee - deposit (deposit applied at return; excess refunded conceptually).
- Multi-line sales and rentals supported.

## Tests
```powershell
python -m pytest -q
```
Service tests for rental pricing live in `tests/services/test_rental_pricing.py` and run without DB/app dependencies.

## Project layout
- `app/models/` - SQLAlchemy models
- `app/services/` - business logic (pricing, inventory movements, sales, rentals)
- `app/blueprints/` - routes (thin)
- `app/templates/` - Jinja + Bootstrap UI
- `tests/` - pytest tests
