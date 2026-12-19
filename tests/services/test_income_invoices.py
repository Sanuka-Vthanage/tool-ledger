from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app import create_app
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental_events import Payment
from app.models.user import User
from app.services.customers import search_customers
from app.services.deposits import apply_deposit, record_deposit, refund_deposit
from app.services.income import get_income_report, get_owed_summary
from app.services.rentals import create_rental
from app.services.sales import create_sale, get_sale_balance
from app.services.search import search_rentals, search_sales
from config import TestConfig


def D(value):
    return Decimal(str(value))


@pytest.fixture()
def app(tmp_path):
    db_path = tmp_path / "income-invoice-test.db"

    class IncomeTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path.as_posix()}"

    app = create_app(IncomeTestConfig)
    with app.app_context():
        db.create_all()
        owner = User(username="owner", full_name="Owner", role=User.ROLE_OWNER, active=True)
        owner.set_password("ownerpass")
        customer = Customer(name="Rafa Perera", phone="555-0100", id_number="AB 1234")
        item = Item(
            sku="SALE-20",
            name="Drill Set",
            sale_price=D("50.00"),
            rent_daily_rate=D("10.00"),
            rent_weekly_rate=None,
            rent_monthly_rate=None,
            deposit_amount=D("20.00"),
            stock_on_hand=500,
            can_sell=True,
            can_rent=True,
            active=True,
        )
        db.session.add_all([owner, customer, item])
        db.session.commit()
        app.config.update(
            TEST_OWNER_ID=owner.id,
            TEST_CUSTOMER_ID=customer.id,
            TEST_ITEM_ID=item.id,
        )
        yield app


def _add_payment(*, sale_id=None, rental_id=None, amount, paid_at, kind=Payment.KIND_PAYMENT, department=None, voided=False):
    db.session.add(
        Payment(
            sale_id=sale_id,
            rental_id=rental_id,
            amount=D(amount),
            method="cash",
            department=department or ("sales" if sale_id else "rental"),
            kind=kind,
            paid_at=paid_at,
            voided=voided,
            created_by_id=1,
        )
    )


def test_income_splits_departments_and_uses_colombo_day(app):
    with app.app_context():
        _add_payment(
            sale_id=None,
            amount="25.00",
            paid_at=datetime(2026, 12, 19, 17, 30, tzinfo=timezone.utc),
            department="sales",
        )
        _add_payment(
            amount="10.00",
            paid_at=datetime(2026, 12, 19, 18, 30, tzinfo=timezone.utc),
            department="rental",
        )
        _add_payment(
            amount="100.00",
            paid_at=datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc),
            department="sales",
            voided=True,
        )
        db.session.commit()

        report = get_income_report(now=datetime(2026, 12, 19, 15, 0, tzinfo=timezone.utc))
        assert report["today"] == {
            "date": "2026-12-19",
            "rental": D("0.00"),
            "sales": D("25.00"),
            "total": D("25.00"),
        }
        assert report["week"]["rental"] == D("10.00")
        assert report["week"]["sales"] == D("25.00")
        assert report["week"]["total"] == D("35.00")
        assert report["week"]["daily"][0]["date"] == "2026-12-19"


def test_deposits_are_not_income_until_applied(app):
    with app.app_context():
        owner_id = app.config["TEST_OWNER_ID"]
        rental = create_rental(
            customer_id=app.config["TEST_CUSTOMER_ID"],
            items=[{"item_id": app.config["TEST_ITEM_ID"], "quantity": 1}],
            rented_out_at=datetime(2026, 12, 19, 8, 0),
            due_at=datetime(2026, 12, 20, 8, 0),
            created_by_id=owner_id,
        )
        paid_at = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
        held = record_deposit(
            rental_id=rental.id,
            amount=D("20.00"),
            paid_at=paid_at,
            created_by_id=owner_id,
        )
        assert get_income_report(now=paid_at)["today"]["total"] == D("0.00")

        refund_deposit(
            deposit_id=held.id,
            reason="Customer cancelled",
            created_by_id=owner_id,
            refunded_at=paid_at,
        )
        assert get_income_report(now=paid_at)["today"]["total"] == D("0.00")

        applied_deposit = record_deposit(
            rental_id=rental.id,
            amount=D("20.00"),
            paid_at=paid_at,
            created_by_id=owner_id,
        )
        apply_deposit(
            deposit_id=applied_deposit.id,
            amount=D("20.00"),
            applied_at=paid_at,
            created_by_id=owner_id,
        )
        report = get_income_report(now=paid_at)
        assert report["today"]["rental"] == D("20.00")
        assert report["today"]["sales"] == D("0.00")


def test_sale_creates_payment_row_and_credit_marker(app):
    with app.app_context():
        owner_id = app.config["TEST_OWNER_ID"]
        customer_id = app.config["TEST_CUSTOMER_ID"]
        item_id = app.config["TEST_ITEM_ID"]

        cash_sale = create_sale(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            payment_method="cash",
            created_by_id=owner_id,
        )
        assert len(cash_sale.payments) == 1
        assert cash_sale.payments[0].amount == D("50.00")
        assert cash_sale.payments[0].department == "sales"

        credit_sale = create_sale(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            payment_method="credit",
            created_by_id=owner_id,
        )
        assert len(credit_sale.payments) == 1
        assert credit_sale.payments[0].amount == D("0.00")
        assert get_sale_balance(credit_sale)["balance"] == D("50.00")


def test_invoice_numbers_are_unique_under_concurrency(app):
    with app.app_context():
        owner_id = app.config["TEST_OWNER_ID"]
        customer_id = app.config["TEST_CUSTOMER_ID"]
        item_id = app.config["TEST_ITEM_ID"]

    def create_one(index):
        with app.app_context():
            sale = create_sale(
                customer_id=customer_id,
                items=[{"item_id": item_id, "quantity": 1}],
                payment_method="cash",
                created_by_id=owner_id,
                note=f"concurrent {index}",
            )
            return sale.invoice_no

    with ThreadPoolExecutor(max_workers=5) as executor:
        invoices = list(executor.map(create_one, range(5)))

    assert len(set(invoices)) == 5
    assert all(invoice.startswith("S-") for invoice in invoices)


def test_search_matches_invoice_customer_name_and_normalized_id(app):
    with app.app_context():
        owner_id = app.config["TEST_OWNER_ID"]
        customer_id = app.config["TEST_CUSTOMER_ID"]
        item_id = app.config["TEST_ITEM_ID"]
        sale = create_sale(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            payment_method="cash",
            created_by_id=owner_id,
        )
        rental = create_rental(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            rented_out_at=datetime(2026, 12, 19, 8, 0),
            due_at=None,
            created_by_id=owner_id,
        )

        assert sale in search_sales(sale.invoice_no)
        assert sale in search_sales("rafa")
        assert sale in search_sales("ab1234")
        assert rental in search_rentals(rental.invoice_no)
        assert rental in search_rentals("AB 123")
        assert search_customers("ab1234")[0].id == customer_id


def test_owed_summary_includes_sale_credits_and_overdue_rentals(app):
    with app.app_context():
        owner_id = app.config["TEST_OWNER_ID"]
        create_sale(
            customer_id=app.config["TEST_CUSTOMER_ID"],
            items=[{"item_id": app.config["TEST_ITEM_ID"], "quantity": 1}],
            payment_method="credit",
            created_by_id=owner_id,
        )
        create_rental(
            customer_id=app.config["TEST_CUSTOMER_ID"],
            items=[{"item_id": app.config["TEST_ITEM_ID"], "quantity": 1}],
            rented_out_at=datetime(2026, 12, 1, 8, 0),
            due_at=datetime(2026, 12, 2, 8, 0),
            created_by_id=owner_id,
        )

        summary = get_owed_summary(now=datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc))
        assert summary["total"] >= D("50.00")
