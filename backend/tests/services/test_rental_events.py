from datetime import datetime, timedelta
from decimal import Decimal

import pytest

from app import create_app
from app.extensions import db
from app.models.audit import AuditLog
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn, RentalReturnLine
from app.models.stock_movement import StockMovement
from app.models.user import User
from app.services.rentals import (
    create_rental,
    get_overdue_rentals,
    get_rental_summary,
    record_activity,
    record_payment,
    record_return,
    void_payment,
    void_return,
)
from config import TestConfig


def D(value):
    return Decimal(str(value))


@pytest.fixture()
def app(tmp_path):
    db_path = tmp_path / "rental-events-test.db"

    class EventTestConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path.as_posix()}"

    app = create_app(EventTestConfig)

    with app.app_context():
        db.create_all()

        owner = User(username="owner", full_name="Owner", role=User.ROLE_OWNER, active=True)
        owner.set_password("ownerpass")
        cashier = User(username="cashier", full_name="Cashier", role=User.ROLE_CASHIER, active=True)
        cashier.set_password("cashierpass")
        customer = Customer(name="Rental Customer")
        item = Item(
            sku="DRILL-10",
            name="Heavy Drill",
            sale_price=D("80.00"),
            rent_daily_rate=D("10.00"),
            rent_weekly_rate=None,
            rent_monthly_rate=None,
            deposit_amount=D("0.00"),
            stock_on_hand=10,
            can_sell=True,
            can_rent=True,
            active=True,
        )
        db.session.add_all([owner, cashier, customer, item])
        db.session.commit()

        start = datetime(2026, 1, 1, 10, 0)
        rental = create_rental(
            customer_id=customer.id,
            items=[{"item_id": item.id, "quantity": 10}],
            rented_out_at=start,
            due_at=start + timedelta(days=30),
            created_by_id=owner.id,
        )

        app.config["EVENT_OWNER_ID"] = owner.id
        app.config["EVENT_CASHIER_ID"] = cashier.id
        app.config["EVENT_ITEM_ID"] = item.id
        app.config["EVENT_RENTAL_ID"] = rental.id
        app.config["EVENT_START"] = start

        yield app

        db.session.remove()
        db.drop_all()


def _rental(app):
    return db.session.get(Rental, app.config["EVENT_RENTAL_ID"])


def _line(app):
    return _rental(app).items[0]


def _item(app):
    return db.session.get(Item, app.config["EVENT_ITEM_ID"])


def _at(app, days):
    return app.config["EVENT_START"] + timedelta(days=days)


def test_partial_returns_and_partial_payments(app):
    rental = _rental(app)
    line = _line(app)
    owner_id = app.config["EVENT_OWNER_ID"]

    first = record_return(
        rental,
        [{"rental_item_id": line.id, "qty": 5, "condition": "ok"}],
        _at(app, 2),
        created_by_id=owner_id,
    )

    summary = get_rental_summary(rental)
    assert summary["billed"] == D("100.00")
    assert summary["balance"] == D("100.00")
    assert summary["items_out"] == 5
    assert summary["status"] == Rental.STATUS_PARTIALLY_RETURNED
    assert first.lines[0].days_charged == 2
    assert first.lines[0].charge == D("100.00")
    assert _item(app).stock_on_hand == 5

    assert get_rental_summary(rental, _at(app, 3))["running_charge"] == D("150.00")

    record_payment(rental, D("100.00"), "cash", created_by_id=owner_id)
    summary = get_rental_summary(rental)
    assert summary["paid"] == D("100.00")
    assert summary["balance"] == D("0.00")
    assert summary["status"] == Rental.STATUS_PARTIALLY_RETURNED

    second = record_return(
        rental,
        [{"rental_item_id": line.id, "qty": 3, "condition": "ok"}],
        _at(app, 4),
        created_by_id=owner_id,
    )
    assert second.lines[0].days_charged == 4
    assert second.lines[0].charge == D("120.00")
    summary = get_rental_summary(rental)
    assert summary["billed"] == D("220.00")
    assert summary["balance"] == D("120.00")

    third = record_return(
        rental,
        [{"rental_item_id": line.id, "qty": 2, "condition": "ok"}],
        _at(app, 6),
        created_by_id=owner_id,
    )
    assert third.lines[0].days_charged == 6
    assert third.lines[0].charge == D("120.00")
    summary = get_rental_summary(rental)
    assert summary["billed"] == D("340.00")
    assert summary["items_out"] == 0
    assert summary["status"] == Rental.STATUS_RETURNED_UNPAID

    record_payment(rental, D("240.00"), "cash", created_by_id=owner_id)
    summary = get_rental_summary(rental)
    assert summary["billed"] == D("340.00")
    assert summary["paid"] == D("340.00")
    assert summary["balance"] == D("0.00")
    assert summary["status"] == Rental.STATUS_PAID
    assert _item(app).stock_on_hand == 10

    charges = sorted(line.charge for line in RentalReturnLine.query.all())
    assert charges == [D("100.00"), D("120.00"), D("120.00")]
    returned_movements = StockMovement.query.filter_by(reason=StockMovement.REASON_RENT_RETURN).all()
    assert sum(movement.quantity_delta for movement in returned_movements) == 10


def test_the_same_tool_can_come_back_twice_on_one_day(app):
    rental = _rental(app)
    lines = [{"rental_item_id": _line(app).id, "qty": 5, "condition": "ok"}]
    for hours in (3, 6):
        event = record_return(
            rental, lines, _at(app, 1) + timedelta(hours=hours), created_by_id=app.config["EVENT_OWNER_ID"]
        )
        assert event.lines[0].days_charged == 2 and event.lines[0].charge == D("100.00")
    assert get_rental_summary(rental)["billed"] == D("200.00")


def test_a_late_tool_gets_the_weekly_rate_for_its_whole_time_out(app):
    rental = _rental(app)
    line = _line(app)
    line.weekly_rate_snapshot = D("50.00")
    owner_id = app.config["EVENT_OWNER_ID"]
    record_return(rental, [{"rental_item_id": line.id, "qty": 9}], _at(app, 2), created_by_id=owner_id)
    last = record_return(rental, [{"rental_item_id": line.id, "qty": 1}], _at(app, 7), created_by_id=owner_id)
    assert last.lines[0].charge == D("50.00")


def test_over_return_is_rejected(app):
    rental = _rental(app)
    line = _line(app)

    with pytest.raises(ValueError, match="only 10 still out"):
        record_return(
            rental,
            [{"rental_item_id": line.id, "qty": 11, "condition": "ok"}],
            _at(app, 2),
            created_by_id=app.config["EVENT_OWNER_ID"],
        )

    assert RentalReturn.query.count() == 0
    assert _item(app).stock_on_hand == 0


def test_damaged_items_are_charged_and_not_restocked(app):
    rental = _rental(app)
    line = _line(app)

    event = record_return(
        rental,
        [
            {
                "rental_item_id": line.id,
                "qty": 2,
                "condition": "damaged",
                "damage_charge": D("15.00"),
            }
        ],
        _at(app, 2),
        created_by_id=app.config["EVENT_OWNER_ID"],
    )

    returned_line = event.lines[0]
    assert returned_line.condition == "damaged"
    assert returned_line.days_charged == 2
    assert returned_line.charge == D("40.00")
    assert returned_line.damage_charge == D("15.00")

    summary = get_rental_summary(rental)
    assert summary["billed"] == D("55.00")
    assert summary["items_out"] == 8
    assert _item(app).stock_on_hand == 0

    movement = StockMovement.query.filter_by(ref_type="rental_return", ref_id=event.id).one()
    assert movement.reason == StockMovement.REASON_DAMAGE
    assert movement.quantity_delta == 0


def test_voids_reverse_balances_and_stock_with_owner_only_audit(app):
    rental = _rental(app)
    line = _line(app)
    owner_id = app.config["EVENT_OWNER_ID"]
    cashier_id = app.config["EVENT_CASHIER_ID"]

    event = record_return(
        rental,
        [{"rental_item_id": line.id, "qty": 4, "condition": "ok"}],
        _at(app, 2),
        created_by_id=owner_id,
    )

    payment = record_payment(rental, D("80.00"), "cash", created_by_id=owner_id)

    with pytest.raises(PermissionError):
        void_payment(payment.id, reason="mistake", created_by_id=cashier_id)
    with pytest.raises(PermissionError):
        void_return(event.id, reason="mistake", created_by_id=cashier_id)
    with pytest.raises(ValueError, match="reason is required"):
        void_payment(payment.id, reason="", created_by_id=owner_id)

    void_payment(payment.id, reason="duplicate payment", created_by_id=owner_id)
    summary = get_rental_summary(rental)
    assert summary["paid"] == D("0.00")
    assert summary["balance"] == D("80.00")

    void_return(event.id, reason="wrong item returned", created_by_id=owner_id)
    summary = get_rental_summary(rental)
    assert summary["billed"] == D("0.00")
    assert summary["balance"] == D("0.00")
    assert summary["items_out"] == 10
    assert summary["status"] == Rental.STATUS_ACTIVE
    assert _item(app).stock_on_hand == 0

    assert db.session.get(Payment, payment.id).voided is True
    assert db.session.get(RentalReturn, event.id).voided is True
    assert [log.action for log in AuditLog.query.order_by(AuditLog.id).all()] == [
        "void_payment",
        "void_return",
    ]


def test_record_activity_records_return_and_payment_together(app):
    rental = _rental(app)
    line = _line(app)

    result = record_activity(
        rental,
        [{"rental_item_id": line.id, "qty": 5, "condition": "ok"}],
        _at(app, 2),
        created_by_id=app.config["EVENT_OWNER_ID"],
    )

    assert result["return"] is not None
    assert result["payment"] is not None
    assert result["payment"].amount == D("100.00")

    summary = get_rental_summary(rental)
    assert summary["billed"] == D("100.00")
    assert summary["paid"] == D("100.00")
    assert summary["balance"] == D("0.00")
    assert summary["status"] == Rental.STATUS_PARTIALLY_RETURNED
    assert _item(app).stock_on_hand == 5


def test_record_activity_rolls_back_return_when_payment_fails(app):
    rental = _rental(app)
    line = _line(app)

    with pytest.raises(ValueError, match="payment exceeds balance"):
        record_activity(
            rental,
            [{"rental_item_id": line.id, "qty": 10, "condition": "ok"}],
            _at(app, 2),
            amount=D("201.00"),
            created_by_id=app.config["EVENT_OWNER_ID"],
        )

    assert RentalReturn.query.count() == 0
    assert Payment.query.count() == 0
    assert _item(app).stock_on_hand == 0


def test_due_at_none_is_never_overdue(app):
    rental = _rental(app)
    rental.due_at = None
    db.session.commit()

    summary = get_rental_summary(rental)
    assert summary["overdue"] is False
    assert summary["overdue_days"] == 0
    assert rental.id not in [entry["rental"].id for entry in get_overdue_rentals()]


def test_overdue_requires_due_date_and_items_out(app):
    base = _rental(app)
    customer_id = base.customer_id
    start = datetime.utcnow() - timedelta(days=6)
    _item(app).stock_on_hand = 20
    db.session.commit()

    rental = create_rental(
        customer_id=customer_id,
        items=[{"item_id": app.config["EVENT_ITEM_ID"], "quantity": 1}],
        rented_out_at=start,
        due_at=start + timedelta(days=3),
        created_by_id=app.config["EVENT_OWNER_ID"],
    )
    summary = get_rental_summary(rental)
    assert summary["overdue"] is True
    assert summary["overdue_days"] >= 2

    record_return(
        rental,
        [{"rental_item_id": rental.items[0].id, "qty": 1, "condition": "ok"}],
        start + timedelta(days=1),
        created_by_id=app.config["EVENT_OWNER_ID"],
    )
    summary = get_rental_summary(rental)
    assert summary["items_out"] == 0
    assert summary["overdue"] is False


def test_get_overdue_rentals_lists_only_past_due_with_items_out(app):
    base = _rental(app)
    base.due_at = None
    db.session.commit()
    customer_id = base.customer_id
    start = datetime.utcnow() - timedelta(days=6)
    item_id = app.config["EVENT_ITEM_ID"]
    owner_id = app.config["EVENT_OWNER_ID"]
    _item(app).stock_on_hand = 20
    db.session.commit()

    overdue_rental = create_rental(
        customer_id=customer_id,
        items=[{"item_id": item_id, "quantity": 2}],
        rented_out_at=start,
        due_at=start + timedelta(days=3),
        created_by_id=owner_id,
    )
    create_rental(
        customer_id=customer_id,
        items=[{"item_id": item_id, "quantity": 1}],
        rented_out_at=start,
        due_at=start + timedelta(days=10),
        created_by_id=owner_id,
    )
    create_rental(
        customer_id=customer_id,
        items=[{"item_id": item_id, "quantity": 1}],
        rented_out_at=start,
        due_at=None,
        created_by_id=owner_id,
    )

    entries = get_overdue_rentals()
    assert [entry["rental"].id for entry in entries] == [overdue_rental.id]
    assert entries[0]["days_overdue"] == 3
    assert entries[0]["items_out"] == 2
    assert entries[0]["customer"].id == customer_id
