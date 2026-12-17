from datetime import datetime
from decimal import Decimal

import pytest

from app import create_app
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from app.models.user import User
from app.services.rentals import create_rental, record_payment, record_return
from config import TestConfig


@pytest.fixture()
def app(tmp_path):
    db_path = tmp_path / "toolledger-test.db"

    class RouteTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path.as_posix()}"

    app = create_app(RouteTestConfig)

    with app.app_context():
        db.create_all()

        owner = User(username="owner", full_name="Owner", role=User.ROLE_OWNER, active=True)
        owner.set_password("ownerpass")
        customer = Customer(name="Test Customer")
        item = Item(
            sku="DRILL-1",
            name="Test Drill",
            sale_price=Decimal("50.00"),
            rent_daily_rate=Decimal("10.00"),
            rent_weekly_rate=Decimal("55.00"),
            rent_monthly_rate=None,
            deposit_amount=Decimal("20.00"),
            stock_on_hand=5,
            can_sell=True,
            can_rent=True,
            active=True,
        )
        db.session.add_all([owner, customer, item])
        db.session.commit()

        rental = create_rental(
            customer_id=customer.id,
            items=[{"item_id": item.id, "quantity": 1}],
            rented_out_at=datetime(2026, 12, 17, 10, 0),
            due_at=datetime(2026, 12, 19, 10, 0),
            created_by_id=owner.id,
        )

        app.config["TEST_CUSTOMER_ID"] = customer.id
        app.config["TEST_ITEM_ID"] = item.id
        app.config["TEST_RENTAL_ID"] = rental.id
        app.config["TEST_RENTAL_OWNER_ID"] = owner.id

        yield app

        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def login(client):
    response = client.post(
        "/login",
        data={"username": "owner", "password": "ownerpass"},
        follow_redirects=False,
    )
    assert response.status_code == 302


def test_owner_can_get_customer_edit_page(client, app):
    login(client)
    customer_id = app.config["TEST_CUSTOMER_ID"]

    response = client.get(f"/customers/{customer_id}/edit")

    assert response.status_code == 200
    assert b"Edit customer" in response.data


def test_owner_can_get_inventory_edit_page(client, app):
    login(client)
    item_id = app.config["TEST_ITEM_ID"]

    response = client.get(f"/inventory/{item_id}/edit")

    assert response.status_code == 200
    assert b"Edit item" in response.data


def test_owner_can_get_inventory_adjust_page(client, app):
    login(client)
    item_id = app.config["TEST_ITEM_ID"]

    response = client.get(f"/inventory/{item_id}/adjust")

    assert response.status_code == 200
    assert b"Adjust stock" in response.data


def test_owner_can_get_rental_detail_page(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    response = client.get(f"/rentals/{rental_id}")

    assert response.status_code == 200
    assert f"Rental #{rental_id}".encode() in response.data


def test_owner_can_get_reports_page(client, app):
    login(client)

    with app.app_context():
        rental = db.session.get(Rental, app.config["TEST_RENTAL_ID"])
        rental.status = Rental.STATUS_RETURNED_UNPAID
        db.session.commit()

    response = client.get("/reports/")

    assert response.status_code == 200
    assert b"Reports" in response.data
    assert b"Returned (unpaid)" in response.data


def test_create_rental_follows_redirect_to_detail(client, app):
    login(client)
    customer_id = app.config["TEST_CUSTOMER_ID"]
    item_id = app.config["TEST_ITEM_ID"]

    response = client.post(
        "/rentals/new",
        data={
            "customer_id": str(customer_id),
            "rented_out_at": "2026-12-17T10:00",
            "due_at": "2026-12-19T10:00",
            "item_id": [str(item_id)],
            "quantity": ["1"],
        },
        follow_redirects=True,
    )

    assert response.status_code == 200
    assert b"Rental #" in response.data


def test_rental_return_and_payment_routes_record_events(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    with app.app_context():
        rental_item_id = db.session.get(Rental, rental_id).items[0].id

    response = client.get(f"/rentals/{rental_id}/return")
    assert response.status_code == 200
    assert b"Record return" in response.data

    response = client.post(
        f"/rentals/{rental_id}/return",
        data={
            "returned_at": "2026-12-19T10:00",
            "note": "returned early",
            "rental_item_id": [str(rental_item_id)],
            "qty": ["1"],
            "condition": ["ok"],
            "damage_charge": ["0.00"],
        },
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Return recorded." in response.data
    assert b"Balance" in response.data

    response = client.get(f"/rentals/{rental_id}/pay")
    assert response.status_code == 200
    assert b"Record payment" in response.data

    response = client.post(
        f"/rentals/{rental_id}/pay",
        data={"amount": "20.00", "method": "cash"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Payment recorded." in response.data
    assert b"paid" in response.data


def test_owner_can_void_rental_events_from_routes(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    with app.app_context():
        rental = db.session.get(Rental, rental_id)
        returned = record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            datetime(2026, 12, 19, 10, 0),
            created_by_id=app.config["TEST_RENTAL_OWNER_ID"],
        )
        paid = record_payment(
            rental,
            Decimal("20.00"),
            created_by_id=app.config["TEST_RENTAL_OWNER_ID"],
        )
        return_id = returned.id
        payment_id = paid.id

    assert client.get(f"/rentals/returns/{return_id}/void").status_code == 200
    assert client.get(f"/rentals/payments/{payment_id}/void").status_code == 200

    response = client.post(
        f"/rentals/payments/{payment_id}/void",
        data={"reason": "duplicate payment"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Payment voided." in response.data

    response = client.post(
        f"/rentals/returns/{return_id}/void",
        data={"reason": "wrong item"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Return voided." in response.data


def test_combined_record_page_records_return_and_payment(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    with app.app_context():
        rental_item_id = db.session.get(Rental, rental_id).items[0].id

    response = client.get(f"/rentals/{rental_id}/record")
    assert response.status_code == 200
    assert b"Record rental activity" in response.data
    assert b"Return items" in response.data
    assert b"Payment" in response.data

    response = client.post(
        f"/rentals/{rental_id}/record",
        data={
            "returned_at": "2026-12-19T10:00",
            "return_note": "returned and paid",
            "rental_item_id": [str(rental_item_id)],
            "qty": ["1"],
            "condition": ["ok"],
            "damage_charge": ["0.00"],
            "pay_full": "1",
            "payment_method": "cash",
            "payment_note": "paid at return",
        },
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Rental return and payment recorded." in response.data

    with app.app_context():
        rental = db.session.get(Rental, rental_id)
        assert RentalReturn.query.count() == 1
        assert Payment.query.count() == 1
        assert rental.status == Rental.STATUS_PAID
        assert rental.total == Decimal("20.00")
        assert rental.amount_paid == Decimal("20.00")

    response = client.get(f"/rentals/{rental_id}/record")
    assert b"Change existing records" in response.data
    assert b"Void return" in response.data
    assert b"Void payment" in response.data


def test_combined_record_page_rejects_overpayment_without_saving_return(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    with app.app_context():
        rental_item_id = db.session.get(Rental, rental_id).items[0].id

    response = client.post(
        f"/rentals/{rental_id}/record",
        data={
            "returned_at": "2026-12-19T10:00",
            "rental_item_id": [str(rental_item_id)],
            "qty": ["1"],
            "condition": ["ok"],
            "damage_charge": ["0.00"],
            "payment_amount": "999.00",
            "payment_method": "cash",
        },
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"payment exceeds balance" in response.data

    with app.app_context():
        assert RentalReturn.query.count() == 0
        assert Payment.query.count() == 0
        assert db.session.get(Rental, rental_id).status == Rental.STATUS_ACTIVE
