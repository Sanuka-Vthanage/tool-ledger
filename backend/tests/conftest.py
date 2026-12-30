from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest
from flask.testing import FlaskClient

from app import create_app
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.user import User
from app.services.rentals import create_rental
from config import TestConfig

ROLES = ("owner", "cashier", "rental_clerk", "storekeeper")
API = "/api/v1"


class ApiClient(FlaskClient):
    """A test client that talks to the API the way the frontend does."""

    def call(self, method, path, body=None, *, header=True):
        headers = {"X-Requested-With": "ToolLedger"} if header else {}
        return self.open(API + path, method=method, json=body, headers=headers)

    def read(self, path):
        response = self.call("GET", path)
        assert response.status_code == 200, response.get_data(as_text=True)
        return response.get_json()

    def send(self, path, body=None, *, status=201, method="POST"):
        response = self.call(method, path, body if body is not None else {})
        assert response.status_code == status, response.get_data(as_text=True)
        return response.get_json()

    def sign_in(self, role):
        self.call("POST", "/auth/logout", {})
        return self.send("/auth/login", {"username": role, "password": f"{role}-pass"}, status=200)


@pytest.fixture()
def empty_app(tmp_path):
    class ApiTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{(tmp_path / 'api.db').as_posix()}"

    app = create_app(ApiTestConfig)
    app.test_client_class = ApiClient
    with app.app_context():
        db.create_all()
    yield app
    with app.app_context():
        db.session.remove()
        db.drop_all()
        db.engine.dispose()


@pytest.fixture()
def api_app(empty_app):
    with empty_app.app_context():
        for role in ROLES:
            user = User(username=role, full_name=role.replace("_", " ").title(), role=role, active=True)
            user.set_password(f"{role}-pass")
            db.session.add(user)
        customer = Customer(name="Test Customer", phone="555-0100", id_number="ID-100", notes="VIP")
        drill = Item(
            sku="DRILL-1",
            name="Test Drill",
            sale_price=Decimal("50.00"),
            rent_daily_rate=Decimal("10.00"),
            rent_weekly_rate=Decimal("55.00"),
            deposit_amount=Decimal("20.00"),
            stock_on_hand=5,
        )
        db.session.add_all([customer, drill])
        db.session.commit()
        owner = User.query.filter_by(username="owner").one()
        now = datetime.now(timezone.utc)
        started = now - timedelta(days=2) + timedelta(minutes=5)
        rental = create_rental(
            customer_id=customer.id,
            items=[{"item_id": drill.id, "quantity": 1}],
            rented_out_at=started,
            due_at=now + timedelta(days=5),
            created_by_id=owner.id,
        )
        empty_app.ids = SimpleNamespace(
            customer=customer.public_id, item=drill.public_id, rental=rental.public_id, rental_pk=rental.id, line=rental.items[0].id, owner=owner.id
        )
    return empty_app


@pytest.fixture()
def ids(api_app):
    return api_app.ids


@pytest.fixture()
def client(api_app):
    return api_app.test_client()


@pytest.fixture()
def owner(client):
    client.sign_in("owner")
    return client
