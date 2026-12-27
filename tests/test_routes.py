from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from flask import render_template

from app import create_app
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from app.models.user import User
from app.services.rentals import create_rental, get_rental_summary, record_payment, record_return
from app.services.sales import create_sale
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
        cashier = User(username="cashier", full_name="Cashier", role=User.ROLE_CASHIER, active=True)
        cashier.set_password("cashierpass")
        rental_clerk = User(
            username="clerk",
            full_name="Rental Clerk",
            role=User.ROLE_RENTAL_CLERK,
            active=True,
        )
        rental_clerk.set_password("clerkpass")
        storekeeper = User(
            username="storekeeper",
            full_name="Storekeeper",
            role=User.ROLE_STOREKEEPER,
            active=True,
        )
        storekeeper.set_password("storekeeperpass")
        customer = Customer(name="Test Customer", phone="555-0100", id_number="ID-100", notes="VIP")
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
        db.session.add_all([owner, cashier, rental_clerk, storekeeper, customer, item])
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


def login(client, username="owner", password="ownerpass"):
    response = client.post(
        "/login",
        data={"username": username, "password": password},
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


def test_customer_json_endpoint_creates_and_validates(client, app):
    login(client)

    response = client.post(
        "/customers/api/new",
        json={"name": "New Customer", "phone": "555-2222", "id_number": "ID-222"},
    )
    assert response.status_code == 201
    assert response.get_json()["name"] == "New Customer"

    with app.app_context():
        from app.models.customer import Customer as CustomerModel

        created = CustomerModel.query.filter_by(name="New Customer").one()
        assert created.phone == "5552222"
        assert created.id_number == "ID-222"

    response = client.post("/customers/api/new", json={"name": "  "})
    assert response.status_code == 400
    assert "name" in response.get_json()["errors"]


def test_new_rental_form_has_customer_modal_and_optional_due_date(client, app):
    login(client)
    customer_id = app.config["TEST_CUSTOMER_ID"]
    item_id = app.config["TEST_ITEM_ID"]

    response = client.get(f"/rentals/new?customer_id={customer_id}")
    assert response.status_code == 200
    assert b"+ New customer" in response.data
    assert b'id="newCustomerModal"' in response.data
    assert f'<option value="{customer_id}" selected>'.encode() in response.data

    response = client.post(
        "/rentals/new",
        data={
            "customer_id": str(customer_id),
            "rented_out_at": "2026-12-18T10:00",
            "due_at": "",
            "item_id": [str(item_id)],
            "quantity": ["1"],
        },
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Rental #" in response.data

    with app.app_context():
        from app.models.rental import Rental as RentalModel

        latest = RentalModel.query.order_by(RentalModel.id.desc()).first()
        assert latest.due_at is None


def test_overdue_badges_dashboard_card_and_navbar_count(client, app):
    login(client)
    rental_id = app.config["TEST_RENTAL_ID"]

    rental = db.session.get(Rental, rental_id)
    rental.rented_out_at = datetime.utcnow() - timedelta(days=6)
    rental.due_at = datetime.utcnow() - timedelta(days=3, hours=1)
    db.session.commit()
    assert get_rental_summary(rental)["overdue"] is True

    response = client.get("/rentals/")
    assert response.status_code == 200
    assert b"Overdue" in response.data

    response = client.get(f"/rentals/{rental_id}")
    assert response.status_code == 200
    assert b"Overdue" in response.data

    response = client.get("/reports/")
    assert response.status_code == 200
    assert b"Overdue rentals" in response.data
    assert b"555-0100" in response.data

    response = client.get("/inventory/")
    assert response.status_code == 200
    assert b"badge text-bg-danger" in response.data


def test_customer_profile_permissions_totals_and_links(client, app):
    customer_id = app.config["TEST_CUSTOMER_ID"]
    item_id = app.config["TEST_ITEM_ID"]
    owner_id = app.config["TEST_RENTAL_OWNER_ID"]

    with app.app_context():
        sale = create_sale(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            payment_method="credit",
            created_by_id=owner_id,
        )
        db.session.add(
            Payment(
                sale_id=sale.id,
                amount=Decimal("20.00"),
                method="cash",
                paid_at=datetime.utcnow(),
                created_by_id=owner_id,
            )
        )
        db.session.commit()

    login(client)
    response = client.get(f"/customers/{customer_id}")
    assert response.status_code == 200
    assert b"Test Customer" in response.data
    assert b"555-0100" in response.data
    assert b"ID-100" in response.data
    assert b"VIP" in response.data
    assert b"Outstanding balance" in response.data
    assert b"Total business done" in response.data
    assert b"Running charge" in response.data
    assert b"Rental #" in response.data
    assert b"Sale #" in response.data
    assert b"New rental" in response.data
    assert b"New sale" in response.data

    client.get("/logout")
    login(client, "cashier", "cashierpass")
    response = client.get(f"/customers/{customer_id}")
    assert response.status_code == 200
    assert b"Outstanding balance" not in response.data
    assert b"Total business done" not in response.data
    assert b"Financial totals are visible to the owner only." in response.data

    client.get("/logout")
    login(client, "clerk", "clerkpass")
    assert client.get(f"/customers/{customer_id}").status_code == 200

    client.get("/logout")
    login(client, "storekeeper", "storekeeperpass")
    assert client.get(f"/customers/{customer_id}").status_code == 403


def test_customer_list_links_profile_and_quick_links_preselect(client, app):
    login(client)
    customer_id = app.config["TEST_CUSTOMER_ID"]

    response = client.get("/customers/")
    assert response.status_code == 200
    assert f"/customers/{customer_id}".encode() in response.data
    assert b"View" in response.data

    response = client.get(f"/rentals/new?customer_id={customer_id}")
    assert f'<option value="{customer_id}" selected>'.encode() in response.data

    response = client.get(f"/sales/new?customer_id={customer_id}")
    assert f'<option value="{customer_id}" selected>'.encode() in response.data


def test_owner_can_render_every_redesigned_page(client, app):
    customer_id = app.config["TEST_CUSTOMER_ID"]
    item_id = app.config["TEST_ITEM_ID"]
    rental_id = app.config["TEST_RENTAL_ID"]
    owner_id = app.config["TEST_RENTAL_OWNER_ID"]

    with app.app_context():
        sale = create_sale(
            customer_id=customer_id,
            items=[{"item_id": item_id, "quantity": 1}],
            payment_method="cash",
            created_by_id=owner_id,
        )
        rental = db.session.get(Rental, rental_id)
        returned = record_return(
            rental,
            [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
            datetime(2026, 12, 19, 10, 0),
            created_by_id=owner_id,
        )
        paid = record_payment(rental, Decimal("20.00"), created_by_id=owner_id)
        sale_id = sale.id
        return_id = returned.id
        payment_id = paid.id

    login(client)
    urls = [
        "/inventory/",
        "/inventory/new",
        f"/inventory/{item_id}/edit",
        f"/inventory/{item_id}/adjust",
        "/customers/",
        "/customers/new",
        f"/customers/{customer_id}",
        f"/customers/{customer_id}/edit",
        "/sales/",
        "/sales/new",
        f"/sales/{sale_id}",
        "/rentals/",
        "/rentals/new",
        f"/rentals/{rental_id}",
        f"/rentals/{rental_id}/record",
        f"/rentals/{rental_id}/return",
        f"/rentals/{rental_id}/pay",
        f"/rentals/returns/{return_id}/void",
        f"/rentals/payments/{payment_id}/void",
        "/reports/",
    ]
    for url in urls:
        response = client.get(url)
        assert response.status_code == 200, (url, response.status_code)

    response = client.get("/login")
    assert response.status_code == 302

    client.get("/logout")
    assert client.get("/login").status_code == 200
    response = client.get("/no-such-page")
    assert response.status_code == 404
    assert b"This page is not available" in response.data

    with app.test_request_context("/"):
        error_page = render_template("500.html")
    assert b"Try that again" in error_page.encode()


def test_deposit_routes_record_apply_and_refund(client, app):
    client.post(
        "/login",
        data={"username": "owner", "password": "ownerpass"},
        follow_redirects=True,
    )
    rental_id = app.config["TEST_RENTAL_ID"]

    response = client.post(
        f"/rentals/{rental_id}/deposits",
        data={"amount": "20.00", "method": "cash", "note": "Deposit held"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Deposit held" in response.data

    with app.app_context():
        deposit = Payment.query.filter_by(
            rental_id=rental_id, kind=Payment.KIND_DEPOSIT_HELD
        ).first()
        assert deposit is not None
        deposit_id = deposit.id

    response = client.post(
        f"/rentals/deposits/{deposit_id}/apply",
        data={"amount": "20.00", "note": "Applied to bill"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert b"Deposit applied to rental" in response.data

    with app.app_context():
        assert any(
            payment.kind == Payment.KIND_PAYMENT and payment.source_payment_id == deposit_id
            for payment in Payment.query.all()
        )



def test_new_rental_form_has_new_item_modal_deposit_and_sale_items(client, app):
    login(client)
    response = client.get("/rentals/new")
    assert response.status_code == 200
    body = response.data
    assert b"New item" in body
    assert b'id="newItemModal"' in body
    assert b"Deposit received" in body
    assert b"Sale items" in body
    assert b'data-remove-row' in body
    assert b'data-insert-row' in body
    assert b'Add item</button>' not in body


def test_inventory_api_new_creates_item_and_respects_roles(client, app):
    login(client, username="clerk", password="clerkpass")
    response = client.post("/inventory/api/new", json={"name": "Unauthorized Item"})
    assert response.status_code in (302, 403)
    client.get("/logout")

    login(client, username="storekeeper", password="storekeeperpass")
    response = client.post(
        "/inventory/api/new",
        json={
            "name": "Inline Widget",
            "sale_price": "12.50",
            "rent_daily_rate": "3.00",
            "deposit_amount": "5.00",
            "stock_on_hand": 3,
            "can_sell": True,
            "can_rent": True,
        },
    )
    assert response.status_code == 201
    data = response.get_json()
    assert data["name"] == "Inline Widget"
    assert data["stock_on_hand"] == 3
    assert data["sku"].startswith("ITEM-")
    with app.app_context():
        from app.models.stock_movement import StockMovement

        assert StockMovement.query.filter_by(
            item_id=data["id"], reason=StockMovement.REASON_OPENING_STOCK
        ).one().quantity_delta == 3


def test_rental_sale_line_routes_and_customer_debt(client, app):
    login(client)
    with app.app_context():
        from app.models.rental_sale_line import RentalSaleLine
        from app.services.customers import get_customer_profile

        item_id = app.config["TEST_ITEM_ID"]
        rental_id = app.config["TEST_RENTAL_ID"]
        customer_id = app.config["TEST_CUSTOMER_ID"]
        before = get_customer_profile(customer_id, show_financials=True)["outstanding_balance"]

    response = client.post(
        f"/rentals/{rental_id}/sale-lines",
        data={"item_id": item_id, "qty": 2, "unit_price": "50.00"},
    )
    assert response.status_code == 302
    with app.app_context():
        line = RentalSaleLine.query.filter_by(rental_id=rental_id).one()
        line_id = line.id
        assert line.line_total == Decimal("100.00")
        after = get_customer_profile(customer_id, show_financials=True)["outstanding_balance"]
        assert after == before + Decimal("100.00")
        detail = client.get(f"/rentals/{rental_id}").data
        assert b"Sale item #" in detail
        assert b"Void sale item" in detail

    response = client.post(
        f"/rentals/sale-lines/{line_id}/void",
        data={"reason": "Mistake"},
    )
    assert response.status_code == 302
    with app.app_context():
        assert db.session.get(RentalSaleLine, line_id).voided is True
        assert get_customer_profile(customer_id, show_financials=True)["outstanding_balance"] == before


def test_customer_form_and_profile_roles(client, app):
    with app.app_context():
        customer_id = app.config["TEST_CUSTOMER_ID"]
    login(client, username="storekeeper", password="storekeeperpass")
    response = client.get("/customers/")
    assert response.status_code == 200
    assert b"ID-100" not in response.data
    assert b"555-0100" not in response.data
    response = client.get(f"/customers/{customer_id}")
    assert response.status_code in (302, 403)
    client.get("/logout")

    login(client)
    response = client.get(f"/customers/{customer_id}/edit")
    assert response.status_code == 200
    assert b'name="title"' in response.data
    assert b'name="whatsapp"' in response.data
    assert b'name="company_name"' in response.data
    assert b'name="site_address"' in response.data
