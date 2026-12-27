from datetime import datetime, timedelta
from decimal import Decimal

import pytest

from app import create_app
from app.extensions import db
from app.models.audit import AuditLog
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment
from app.models.stock_movement import StockMovement
from app.models.user import User
from app.services.customers import create_customer, normalize_phone, search_customers
from app.services.deposits import record_deposit, remaining_amount, settle_deposits
from app.services.income import get_income_report
from app.services.inventory import create_item
from app.services.rental_sale_lines import void_rental_sale_line
from app.services.rentals import (
    add_rental_sale_line,
    create_rental,
    get_rental_summary,
    record_payment,
    record_return,
    void_payment,
)
from config import TestConfig


def D(value):
    return Decimal(str(value))


@pytest.fixture()
def app(tmp_path):
    db_path = tmp_path / "rental-sale-lines-test.db"

    class SaleLinesTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path.as_posix()}"

    app = create_app(SaleLinesTestConfig)

    with app.app_context():
        db.create_all()

        owner = User(username="owner", full_name="Owner", role=User.ROLE_OWNER, active=True)
        owner.set_password("ownerpass")
        clerk = User(username="clerk", full_name="Clerk", role=User.ROLE_RENTAL_CLERK, active=True)
        clerk.set_password("clerkpass")
        storekeeper = User(username="store", full_name="Store", role=User.ROLE_STOREKEEPER, active=True)
        storekeeper.set_password("storepass")
        customer = Customer(
            title="Mr.",
            name="Sale Customer",
            phone="+94771234567",
            id_number="ID-100",
            company_name="Builders Ltd",
            site_address="Site 12",
        )
        rent_item = Item(
            sku="RENT-1",
            name="Rental Drill",
            sale_price=D("90.00"),
            rent_daily_rate=D("10.00"),
            deposit_amount=D("30.00"),
            stock_on_hand=10,
            can_sell=True,
            can_rent=True,
            active=True,
        )
        sale_item = Item(
            sku="SALE-1",
            name="Concrete Mix",
            sale_price=D("25.00"),
            rent_daily_rate=D("0.00"),
            deposit_amount=D("0.00"),
            stock_on_hand=10,
            can_sell=True,
            can_rent=False,
            active=True,
        )
        db.session.add_all([owner, clerk, storekeeper, customer, rent_item, sale_item])
        db.session.commit()

        app.config["OWNER_ID"] = owner.id
        app.config["CLERK_ID"] = clerk.id
        app.config["STOREKEEPER_ID"] = storekeeper.id
        app.config["CUSTOMER_ID"] = customer.id
        app.config["RENT_ITEM_ID"] = rent_item.id
        app.config["SALE_ITEM_ID"] = sale_item.id
        app.config["START"] = datetime(2026, 12, 20, 9, 0)

        yield app

        db.session.remove()
        db.drop_all()


def _create_rental(app, **kwargs):
    start = app.config["START"]
    defaults = {
        "customer_id": app.config["CUSTOMER_ID"],
        "items": [{"item_id": app.config["RENT_ITEM_ID"], "quantity": 1}],
        "rented_out_at": start,
        "due_at": start + timedelta(days=3),
        "created_by_id": app.config["CLERK_ID"],
    }
    defaults.update(kwargs)
    return create_rental(**defaults)


def test_inline_item_creation_auto_sku_opening_stock_and_warnings(app):
    with app.app_context():
        item, warnings = create_item(
            name="Extension Cord",
            sale_price=D("15.00"),
            rent_daily_rate=D("5.00"),
            deposit_amount=D("10.00"),
            stock_on_hand=4,
            can_sell=True,
            can_rent=True,
            created_by_id=app.config["STOREKEEPER_ID"],
        )
        assert item.sku.startswith("ITEM-")
        assert item.stock_on_hand == 4
        assert warnings == []
        movement = StockMovement.query.filter_by(
            item_id=item.id, reason=StockMovement.REASON_OPENING_STOCK
        ).one()
        assert movement.quantity_delta == 4
        assert movement.department == StockMovement.DEPT_SALES

        with pytest.raises(ValueError, match="SKU"):
            create_item(
                sku="SALE-1",
                name="Different Name",
                created_by_id=app.config["STOREKEEPER_ID"],
            )

        _, similar_warnings = create_item(
            name="Concrete Mixer",
            created_by_id=app.config["STOREKEEPER_ID"],
        )
        assert any("similar" in warning.casefold() for warning in similar_warnings)


def test_customer_display_name_normalization_duplicates_and_search(app):
    with app.app_context():
        assert normalize_phone("0771234567") == "+94771234567"
        assert normalize_phone("+94 77 123 4567") == "+94771234567"
        customer, warnings = create_customer(
            title="Dr.",
            name="New Person",
            phone="0779998887",
            id_number="ID-100",
            company_name="Acme Co",
            whatsapp="0779998887",
            whatsapp_same_as_phone=True,
        )
        assert customer.display_name == "Dr. New Person"
        assert customer.phone == "+94779998887"
        assert customer.whatsapp == "+94779998887"
        assert any(entry["display_name"] == "Mr. Sale Customer" for entry in warnings["duplicate"])

        matches = search_customers("Builders")
        assert any(entry.id == app.config["CUSTOMER_ID"] for entry in matches)
        matches = search_customers("0771234567")
        assert any(entry.id == app.config["CUSTOMER_ID"] for entry in matches)

        company_only, _ = create_customer(company_name="Only Company")
        assert company_only.display_name == "Only Company"
        phone_only, _ = create_customer(phone="0112345678")
        assert phone_only.display_name == phone_only.phone


def test_rental_deposit_is_held_then_applied_or_refunded_on_final_bill(app):
    with app.app_context():
        start = app.config["START"]
        rental = _create_rental(app)
        held = record_deposit(
            rental_id=rental.id,
            amount=D("50.00"),
            paid_at=start,
            created_by_id=app.config["OWNER_ID"],
        )
        assert get_income_report(now=start)["today"]["total"] == D("0.00")

        record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            start + timedelta(days=2),
            created_by_id=app.config["CLERK_ID"],
        )
        summary = get_rental_summary(rental)
        assert summary["billed"] == D("20.00")
        assert summary["paid"] == D("20.00")
        assert summary["balance"] == D("0.00")
        assert summary["status"] == Rental.STATUS_PAID
        assert remaining_amount(held.id) == D("0.00")
        report = get_income_report(now=start + timedelta(days=2))
        assert report["today"]["rental"] == D("20.00")
        assert report["today"]["sales"] == D("0.00")


def test_excess_deposit_refunded_and_not_counted_twice(app):
    with app.app_context():
        start = app.config["START"]
        rental = _create_rental(app, deposit_amount=D("50.00"))
        deposits = [p for p in rental.payments if p.kind == Payment.KIND_DEPOSIT_HELD]
        assert len(deposits) == 1
        assert get_income_report(now=start)["today"]["total"] == D("0.00")

        record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            start + timedelta(days=1),
            created_by_id=app.config["CLERK_ID"],
        )
        summary = get_rental_summary(rental)
        assert summary["billed"] == D("10.00")
        assert summary["paid"] == D("10.00")
        assert summary["balance"] == D("0.00")
        refunds = [
            p for p in rental.payments if p.kind == Payment.KIND_DEPOSIT_REFUND
        ]
        assert len(refunds) == 1
        assert refunds[0].amount == D("-40.00")
        assert get_income_report(now=start + timedelta(days=1))["today"]["rental"] == D("10.00")


def test_deposit_partial_refund_and_settle_deposits(app):
    with app.app_context():
        start = app.config["START"]
        rental = _create_rental(app)
        held = record_deposit(
            rental_id=rental.id,
            amount=D("50.00"),
            paid_at=start,
            created_by_id=app.config["OWNER_ID"],
        )
        settle_deposits(rental_id=rental.id, created_by_id=app.config["CLERK_ID"], as_of=start)
        assert get_rental_summary(rental)["paid"] == D("0.00")
        assert remaining_amount(held.id) == D("50.00")

        record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            start + timedelta(days=1),
            created_by_id=app.config["CLERK_ID"],
        )
        refunds = [
            p for p in rental.payments if p.kind == Payment.KIND_DEPOSIT_REFUND
        ]
        assert len(refunds) == 1
        assert refunds[0].amount == D("-40.00")
        assert remaining_amount(held.id) == D("0.00")


def test_sale_lines_reduce_stock_add_balance_and_void_restores_stock(app):
    with app.app_context():
        rental = _create_rental(app)
        item = db.session.get(Item, app.config["SALE_ITEM_ID"])
        line = add_rental_sale_line(
            rental_id=rental.id,
            item_id=item.id,
            qty=2,
            created_by_id=app.config["CLERK_ID"],
        )
        assert line.line_total == D("50.00")
        assert item.stock_on_hand == 8
        movement = StockMovement.query.filter_by(
            item_id=item.id, reason=StockMovement.REASON_SALE, ref_type="rental_sale_line"
        ).one()
        assert movement.quantity_delta == -2
        assert movement.department == StockMovement.DEPT_SALES
        summary = get_rental_summary(rental)
        assert summary["sale_charges"] == D("50.00")
        assert summary["billed"] == D("50.00")
        assert summary["balance"] == D("50.00")

        void_rental_sale_line(
            line_id=line.id,
            reason="Wrong item",
            created_by_id=app.config["OWNER_ID"],
        )
        assert item.stock_on_hand == 10
        assert StockMovement.query.filter_by(
            item_id=item.id, reason=StockMovement.REASON_SALE_VOID
        ).one().quantity_delta == 2
        assert get_rental_summary(rental)["sale_charges"] == D("0.00")
        assert AuditLog.query.filter_by(action="void_rental_sale_line").count() == 1


def test_payment_allocates_sale_lines_first_then_rental_and_voids_group(app):
    with app.app_context():
        start = app.config["START"]
        rental = _create_rental(app)
        add_rental_sale_line(
            rental_id=rental.id,
            item_id=app.config["SALE_ITEM_ID"],
            qty=2,
            created_by_id=app.config["CLERK_ID"],
        )
        record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            start + timedelta(days=2),
            created_by_id=app.config["CLERK_ID"],
        )
        assert get_rental_summary(rental)["balance"] == D("70.00")

        primary = record_payment(
            rental,
            D("70.00"),
            "cash",
            created_by_id=app.config["CLERK_ID"],
            paid_at=start + timedelta(days=2),
        )
        payments = [
            p
            for p in Payment.query.filter_by(rental_id=rental.id, kind=Payment.KIND_PAYMENT)
            .order_by(Payment.id)
            .all()
        ]
        assert len(payments) == 2
        assert payments[0].department == "sales"
        assert payments[0].amount == D("50.00")
        assert payments[1].department == "rental"
        assert payments[1].amount == D("20.00")
        assert payments[0].allocation_group_id == primary.id
        assert payments[1].allocation_group_id == primary.id
        assert get_rental_summary(rental)["status"] == Rental.STATUS_PAID
        income = get_income_report(now=start + timedelta(days=2))
        assert income["today"]["sales"] == D("50.00")
        assert income["today"]["rental"] == D("20.00")

        void_payment(
            primary.id,
            reason="Payment reversed",
            created_by_id=app.config["OWNER_ID"],
        )
        assert all(p.voided for p in payments)
        assert get_rental_summary(rental)["balance"] == D("70.00")
        assert get_rental_summary(rental)["status"] == Rental.STATUS_RETURNED_UNPAID
