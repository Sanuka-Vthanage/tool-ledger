from datetime import datetime, timedelta, timezone

from app.extensions import db
from app.models.rental import Rental
from app.models.rental_events import Payment


def test_a_shop_without_payments(owner, ids):
    board = owner.read("/dashboard")
    assert board["till"] == {"cash": "0.00", "card": "0.00", "bank": "0.00"}
    assert (board["yesterday"], board["last_week_so_far"], board["owing"]) == ("0.00", "0.00", [])
    assert [event["kind"] for event in board["activity"]] == ["rental"]


def test_the_till_counts_deposits_once_and_leaves_out_voids(owner, ids):
    path = f"/rentals/{ids.rental}"
    owner.send(f"{path}/deposits", {"amount": "30"})
    owner.send(f"{path}/payments", {"amount": "5", "method": "bank"})
    paid = owner.send(f"{path}/payments", {"amount": "7", "method": "card"})
    owner.send(f"/payments/{paid['payments'][-1]['id']}/void", {"reason": "wrong"}, status=204)
    # Billed 20, of which 5 is paid: the deposit covers 15 and the other 15 is handed back.
    owner.send(f"{path}/returns", {"lines": [{"rental_item_id": ids.line, "quantity": 1}]})
    board = owner.read("/dashboard")
    assert board["till"] == {"cash": "15.00", "card": "0.00", "bank": "5.00"}
    assert board["today"]["total"] != "0.00"


def test_due_soon_leaves_out_overdue_and_far_away(api_app, owner, ids):
    def due(days):
        with api_app.app_context():
            db.session.get(Rental, ids.rental_pk).due_at = datetime.now(timezone.utc) + timedelta(days=days)
            db.session.commit()
        return [row["id"] for row in owner.read("/dashboard")["due_soon"]]

    assert due(2) == [ids.rental]
    assert due(-1) == [] and due(9) == []


def test_owing_adds_rentals_and_sales_and_is_for_the_owner_only(owner, ids):
    line = [{"item_id": ids.item, "quantity": 1}]
    owner.send("/sales", {"customer_id": ids.customer, "payment_method": "credit", "items": line})
    owner.send(f"/rentals/{ids.rental}/returns", {"lines": [{"rental_item_id": ids.line, "quantity": 1}]})
    owing = owner.read("/dashboard")["owing"]
    assert [(row["customer"]["id"], row["amount"]) for row in owing] == [(ids.customer, "70.00")]
    owner.sign_in("cashier")
    assert owner.read("/dashboard")["owing"] is None


def test_activity_joins_split_payments_and_follows_the_role(owner, ids):
    path = f"/rentals/{ids.rental}"
    owner.send(f"{path}/sale-lines", {"item_id": ids.item, "quantity": 1})
    owner.send(f"{path}/payments", {"amount": "60"})
    owner.send("/sales", {"payment_method": "cash", "items": [{"item_id": ids.item, "quantity": 1}]})
    events = owner.read("/dashboard")["activity"]
    assert [(e["kind"], e["amount"]) for e in events] == [("sale", "50.00"), ("payment", "60.00"), ("rental", None)]
    seen = {}
    for role in ("cashier", "rental_clerk", "storekeeper"):
        owner.sign_in(role)
        seen[role] = {event["area"] for event in owner.read("/dashboard")["activity"]}
    assert seen == {"cashier": {"sales"}, "rental_clerk": {"rentals"}, "storekeeper": set()}


def test_popular_and_low_stock(owner, ids):
    board = owner.read("/dashboard")
    assert [(row["id"], row["taken"]) for row in board["popular"]] == [(ids.item, 1)]
    assert [row["id"] for row in board["low_stock"]] == [ids.item]


def test_yesterday_is_set_against_today(api_app, owner, ids):
    owner.send(f"/rentals/{ids.rental}/payments", {"amount": "12"})
    with api_app.app_context():
        Payment.query.one().paid_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.session.commit()
    board = owner.read("/dashboard")
    assert (board["today"]["total"], board["yesterday"]) == ("0.00", "12.00")


def test_each_item_has_its_own_low_stock_level(owner, ids):
    def low():
        return [row["name"] for row in owner.read("/dashboard")["low_stock"]]

    cement = owner.send("/items", {"name": "Cement", "sku": "CB", "stock_on_hand": 40, "low_stock_level": 50})
    nails = owner.send("/items", {"name": "Nails", "sku": "NL", "stock_on_hand": 6})
    assert (cement["low_stock_level"], nails["low_stock_level"]) == (50, 5)
    assert "Cement" in low() and "Nails" not in low()

    path = f"/items/{cement['id']}"
    changed = owner.send(path, {"name": "Cement", "sku": "CB", "low_stock_level": 0}, status=200, method="PUT")
    assert changed["low_stock_level"] == 0 and "Cement" not in low()
    kept = owner.send(path, {"name": "Cement 50kg", "sku": "CB"}, status=200, method="PUT")
    assert kept["low_stock_level"] == 0
    refused = owner.call("PUT", path, {"name": "Cement", "sku": "CB", "low_stock_level": -1})
    assert refused.status_code == 400 and "low_stock_level" in refused.get_json()["error"]["fields"]

    # A tool that is only rented comes back, so it is never listed.
    owner.send("/items", {"name": "Mixer", "sku": "MX", "can_sell": False})
    assert "Mixer" not in low()
