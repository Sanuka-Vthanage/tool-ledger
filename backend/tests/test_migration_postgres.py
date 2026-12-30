import os
import subprocess
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

MIGRATION_URL_ENV = "MIGRATION_TEST_DATABASE_URL"
PREVIOUS_REVISION = "711df48fe4fe"
REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(
    not os.environ.get(MIGRATION_URL_ENV),
    reason=f"set {MIGRATION_URL_ENV} to run the PostgreSQL migration test",
)
def test_postgres_migration_backfills_payments_and_invoices():
    url = os.environ[MIGRATION_URL_ENV]
    env = {**os.environ, "DATABASE_URL": url}
    engine = create_engine(url, isolation_level="AUTOCOMMIT")

    with engine.connect() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))

    def flask_db(*args):
        result = subprocess.run(
            [sys.executable, "-m", "flask", "db", *args],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
        )
        assert result.returncode == 0, result.stderr + result.stdout

    flask_db("upgrade", PREVIOUS_REVISION)

    created_at = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, full_name, password_hash, role, active, created_at) "
                "VALUES (1, :username, :full_name, :password_hash, :role, :active, :created_at)"
            ),
            {
                "username": "migration-owner",
                "full_name": "Migration Owner",
                "password_hash": "x",
                "role": "owner",
                "active": True,
                "created_at": created_at,
            },
        )
        connection.execute(
            text(
                "INSERT INTO customers (id, name, created_at) "
                "VALUES (1, :name, :created_at)"
            ),
            {"name": "Migration Customer", "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO items "
                "(id, sku, name, sale_price, rent_daily_rate, deposit_amount, stock_on_hand, "
                "can_sell, can_rent, active, created_at) "
                "VALUES (1, :sku, :name, :sale_price, :rent_daily_rate, :deposit_amount, "
                ":stock_on_hand, :can_sell, :can_rent, :active, :created_at)"
            ),
            {
                "sku": "MIGRATION-1",
                "name": "Migration Drill",
                "sale_price": Decimal("50.00"),
                "rent_daily_rate": Decimal("10.00"),
                "deposit_amount": Decimal("20.00"),
                "stock_on_hand": 10,
                "can_sell": True,
                "can_rent": True,
                "active": True,
                "created_at": created_at,
            },
        )
        connection.execute(
            text(
                "INSERT INTO sales "
                "(id, customer_id, department, status, subtotal, discount, total, "
                "payment_method, paid_at, created_by_id, created_at) "
                "VALUES (1, 1, 'sales', 'completed', 50.00, 0.00, 50.00, 'cash', "
                ":paid_at, 1, :created_at)"
            ),
            {"paid_at": created_at, "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO sale_items "
                "(id, sale_id, item_id, quantity, unit_price, line_total) "
                "VALUES (1, 1, 1, 1, 50.00, 50.00)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO rentals "
                "(id, customer_id, department, status, rented_out_at, due_at, deposit_total, "
                "rental_subtotal, late_fee, damage_fee, total, amount_paid, created_by_id, created_at) "
                "VALUES (1, 1, 'rental', 'active', :rented_out_at, :due_at, 20.00, "
                "10.00, 0.00, 0.00, 10.00, 10.00, 1, :created_at)"
            ),
            {"rented_out_at": created_at, "due_at": created_at, "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO rental_items "
                "(id, rental_id, item_id, quantity, daily_rate_snapshot, deposit_snapshot, "
                "line_subtotal) VALUES (1, 1, 1, 1, 10.00, 20.00, 10.00)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO payments "
                "(id, rental_id, amount, method, paid_at, created_by_id, voided, created_at) "
                "VALUES (1, 1, 10.00, 'cash', :paid_at, 1, :voided, :created_at)"
            ),
            {"paid_at": created_at, "voided": False, "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO payments "
                "(id, rental_id, amount, method, paid_at, created_by_id, voided, void_reason, created_at) "
                "VALUES (2, 1, 5.00, 'cash', :paid_at, 1, :voided, :reason, :created_at)"
            ),
            {
                "paid_at": created_at,
                "voided": True,
                "reason": "Old voided payment",
                "created_at": created_at,
            },
        )

    flask_db("upgrade", "head")

    with engine.connect() as connection:
        sale_invoice = connection.execute(
            text("SELECT invoice_no FROM sales WHERE id = 1")
        ).scalar_one()
        rental_invoice = connection.execute(
            text("SELECT invoice_no FROM rentals WHERE id = 1")
        ).scalar_one()
        counters = connection.execute(
            text("SELECT prefix, year, last_value FROM invoice_counters ORDER BY prefix")
        ).all()
        payments = connection.execute(
            text(
                "SELECT id, sale_id, rental_id, amount, department, kind, voided "
                "FROM payments ORDER BY id"
            )
        ).all()
        sale_item_count = connection.execute(
            text("SELECT COUNT(*) FROM sale_items WHERE sale_id = 1")
        ).scalar_one()
        rental_item_count = connection.execute(
            text("SELECT COUNT(*) FROM rental_items WHERE rental_id = 1")
        ).scalar_one()

    assert sale_invoice == "S-2026-0001"
    assert rental_invoice == "R-2026-0001"
    assert [(row.prefix, row.year, row.last_value) for row in counters] == [
        ("R", 2026, 1),
        ("S", 2026, 1),
    ]
    by_id = {row.id: row for row in payments}
    assert by_id[1].department == "rental"
    assert by_id[1].kind == "payment"
    assert by_id[1].voided is False
    assert by_id[2].voided is True
    assert by_id[3].sale_id == 1
    assert by_id[3].amount == Decimal("50.00")
    assert by_id[3].department == "sales"
    assert by_id[3].kind == "payment"
    assert by_id[3].voided is False
    assert sale_item_count == 1
    assert rental_item_count == 1


@pytest.mark.skipif(
    not os.environ.get(MIGRATION_URL_ENV),
    reason=f"set {MIGRATION_URL_ENV} to run the PostgreSQL migration test",
)
def test_postgres_migration_extends_customers_and_rental_sale_lines():
    url = os.environ[MIGRATION_URL_ENV]
    env = {**os.environ, "DATABASE_URL": url}
    engine = create_engine(url, isolation_level="AUTOCOMMIT")

    with engine.connect() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))

    def flask_db(*args):
        result = subprocess.run(
            [sys.executable, "-m", "flask", "db", *args],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
        )
        assert result.returncode == 0, result.stderr + result.stdout

    flask_db("upgrade", "8f4c2d9a1e77")

    created_at = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, full_name, password_hash, role, active, created_at) "
                "VALUES (1, :username, :full_name, :password_hash, :role, :active, :created_at)"
            ),
            {
                "username": "migration-owner-2",
                "full_name": "Migration Owner 2",
                "password_hash": "x",
                "role": "owner",
                "active": True,
                "created_at": created_at,
            },
        )
        connection.execute(
            text(
                "INSERT INTO customers (id, name, created_at) "
                "VALUES (1, :name, :created_at)"
            ),
            {"name": "Migration Customer", "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO items "
                "(id, sku, name, sale_price, rent_daily_rate, deposit_amount, stock_on_hand, "
                "can_sell, can_rent, active, created_at) "
                "VALUES (1, :sku, :name, :sale_price, :rent_daily_rate, :deposit_amount, "
                ":stock_on_hand, :can_sell, :can_rent, :active, :created_at)"
            ),
            {
                "sku": "MIGRATION-2",
                "name": "Migration Saw",
                "sale_price": Decimal("40.00"),
                "rent_daily_rate": Decimal("12.00"),
                "deposit_amount": Decimal("25.00"),
                "stock_on_hand": 5,
                "can_sell": True,
                "can_rent": True,
                "active": True,
                "created_at": created_at,
            },
        )
        connection.execute(
            text(
                "INSERT INTO rentals "
                "(id, customer_id, department, status, rented_out_at, due_at, deposit_total, "
                "rental_subtotal, late_fee, damage_fee, total, amount_paid, created_by_id, created_at, "
                "invoice_no) "
                "VALUES (1, 1, 'rental', 'active', :rented_out_at, :due_at, 25.00, "
                "12.00, 0.00, 0.00, 12.00, 0.00, 1, :created_at, 'R-2026-0001')"
            ),
            {"rented_out_at": created_at, "due_at": created_at, "created_at": created_at},
        )
        connection.execute(
            text(
                "INSERT INTO rental_items "
                "(id, rental_id, item_id, quantity, daily_rate_snapshot, deposit_snapshot, "
                "line_subtotal) VALUES (1, 1, 1, 1, 12.00, 25.00, 12.00)"
            )
        )

    flask_db("upgrade", "head")

    with engine.connect() as connection:
        customer = connection.execute(
            text(
                "SELECT name, title, phone, whatsapp, company_name, site_address "
                "FROM customers WHERE id = 1"
            )
        ).one()
        rental = connection.execute(
            text("SELECT invoice_no, site_address FROM rentals WHERE id = 1")
        ).one()
        columns = {
            row[0]
            for row in connection.execute(text("SELECT column_name FROM information_schema.columns WHERE table_name = 'rental_sale_lines'"))
        }
        payment_columns = {
            row[0]
            for row in connection.execute(text("SELECT column_name FROM information_schema.columns WHERE table_name = 'payments'"))
        }
        name_nullable = connection.execute(
            text(
                "SELECT is_nullable FROM information_schema.columns "
                "WHERE table_name = 'customers' AND column_name = 'name'"
            )
        ).scalar_one()

    assert customer.name == "Migration Customer"
    assert customer.title is None
    assert customer.phone is None
    assert customer.whatsapp is None
    assert customer.company_name is None
    assert customer.site_address is None
    assert rental.invoice_no == "R-2026-0001"
    assert rental.site_address is None
    assert name_nullable == "YES"
    assert {"id", "rental_id", "item_id", "qty", "unit_price", "line_total", "voided", "void_reason"} <= columns
    assert "allocation_group_id" in payment_columns

    tables = ("customers", "items", "rentals")
    with engine.connect() as connection:
        ids = [connection.execute(text(f"SELECT public_id FROM {table}")).scalar_one() for table in tables]
    assert all(len(value) == 16 and value.isalnum() for value in ids) and len(set(ids)) == 3

    flask_db("downgrade", "e6a1c9b2d7f5")
    with engine.connect() as connection:
        left = connection.execute(
            text(
                "SELECT count(*) FROM information_schema.columns "
                "WHERE table_schema = 'public' AND (column_name = 'public_id' OR table_name = 'user_sessions')"
            )
        ).scalar_one()
        assert left == 0
        assert connection.execute(text("SELECT name FROM customers WHERE id = 1")).scalar_one() == "Migration Customer"
    flask_db("upgrade", "head")
    flask_db("check")
