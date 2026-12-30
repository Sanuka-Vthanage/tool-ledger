from datetime import datetime, timedelta
from decimal import Decimal

import pytest

from app import create_app
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental_events import Payment
from app.models.user import User
from app.services.customers import get_customer_profile
from app.services.rentals import create_rental, record_return
from app.services.sales import create_sale
from config import TestConfig


@pytest.fixture()
def app(tmp_path):
    db_path = tmp_path / "customer-profile-test.db"

    class ProfileTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path.as_posix()}"

    app = create_app(ProfileTestConfig)

    with app.app_context():
        db.create_all()

        owner = User(username="owner", full_name="Owner", role=User.ROLE_OWNER, active=True)
        owner.set_password("ownerpass")
        customer = Customer(
            name="Profile Customer",
            phone="555-9000",
            id_number="ID-900",
            notes="Key customer",
        )
        item = Item(
            sku="PROFILE-1",
            name="Profile Item",
            sale_price=Decimal("50.00"),
            rent_daily_rate=Decimal("10.00"),
            rent_weekly_rate=None,
            rent_monthly_rate=None,
            deposit_amount=Decimal("0.00"),
            stock_on_hand=10,
            can_sell=True,
            can_rent=True,
            active=True,
        )
        db.session.add_all([owner, customer, item])
        db.session.commit()

        start = datetime.utcnow() - timedelta(days=6)
        rental = create_rental(
            customer_id=customer.id,
            items=[{"item_id": item.id, "quantity": 2}],
            rented_out_at=start,
            due_at=start + timedelta(days=3),
            created_by_id=owner.id,
        )
        record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            start + timedelta(days=2),
            created_by_id=owner.id,
        )
        sale = create_sale(
            customer_id=customer.id,
            items=[{"item_id": item.id, "quantity": 1}],
            payment_method="credit",
            created_by_id=owner.id,
        )
        db.session.add(
            Payment(
                sale_id=sale.id,
                amount=Decimal("20.00"),
                method="cash",
                paid_at=datetime.utcnow(),
                created_by_id=owner.id,
            )
        )
        db.session.commit()

        app.config["PROFILE_CUSTOMER_ID"] = customer.id
        app.config["PROFILE_OWNER_ID"] = owner.id

        yield app

        db.session.remove()
        db.drop_all()


def test_customer_profile_calculates_balances_totals_and_history(app):
    with app.app_context():
        profile = get_customer_profile(app.config["PROFILE_CUSTOMER_ID"], show_financials=True)

        assert profile["customer"].name == "Profile Customer"
        assert profile["outstanding_balance"] == Decimal("50.00")
        assert profile["total_business"] == Decimal("70.00")
        assert profile["rental_count"] == 1
        assert profile["last_activity"] is not None
        assert len(profile["active_rentals"]) == 1
        assert profile["active_rentals"][0][1]["running_charge"] > Decimal("0.00")
        assert len(profile["credit_sales"]) == 1
        assert profile["credit_sales"][0][1]["balance"] == Decimal("30.00")
        assert [entry["kind"] for entry in profile["history"]] == ["Sale", "Rental"]


def test_customer_profile_respects_financial_visibility_flag(app):
    with app.app_context():
        profile = get_customer_profile(app.config["PROFILE_CUSTOMER_ID"], show_financials=False)

        assert profile["show_financials"] is False
        assert profile["rental_count"] == 1
        assert profile["outstanding_balance"] == Decimal("50.00")
