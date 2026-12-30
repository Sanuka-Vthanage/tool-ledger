from datetime import datetime, timedelta, timezone

import pytest

from app import create_app
from app.extensions import db
from app.models.audit import AuditLog
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from config import Config, TestConfig
from tests.conftest import API, ROLES

COLOMBO_OFFSET = timezone(timedelta(hours=5, minutes=30))


def error_of(response, status=400):
    assert response.status_code == status, response.get_data(as_text=True)
    return response.get_json()["error"]


# ---- access ----------------------------------------------------------------------------------------------------

ANYONE = set(ROLES)
SELL = {"owner", "cashier"}
RENT = {"owner", "rental_clerk"}
FRONT = {"owner", "cashier", "rental_clerk"}
STOCK = {"owner", "storekeeper"}
OWNER = {"owner"}

ACCESS = {
    ("GET", "/customers"): ANYONE,
    ("POST", "/customers"): FRONT,
    ("GET", "/customers/1"): FRONT,
    ("GET", "/customers/1/people"): FRONT,
    ("PUT", "/customers/1"): FRONT,
    ("GET", "/dashboard"): ANYONE,
    ("GET", "/dashboard/overdue-count"): ANYONE,
    ("GET", "/items"): ANYONE,
    ("POST", "/items"): STOCK,
    ("GET", "/items/1"): ANYONE,
    ("PUT", "/items/1"): STOCK,
    ("POST", "/items/1/adjust"): STOCK,
    ("GET", "/items/1/movements"): ANYONE,
    ("GET", "/sales"): SELL,
    ("POST", "/sales"): SELL,
    ("GET", "/sales/1"): SELL,
    ("POST", "/sales/1/payments"): SELL,
    ("GET", "/rentals"): RENT,
    ("POST", "/rentals"): RENT,
    ("GET", "/rentals/1"): RENT,
    ("POST", "/rentals/1/activity"): RENT,
    ("POST", "/rentals/1/returns"): RENT,
    ("POST", "/rentals/1/payments"): RENT,
    ("POST", "/rentals/1/refund-credit"): RENT,
    ("POST", "/rentals/1/sale-lines"): RENT,
    ("POST", "/rentals/1/deposits"): RENT,
    ("POST", "/rentals/1/deposits/settle"): RENT,
    ("POST", "/deposits/1/apply"): RENT,
    ("POST", "/deposits/1/refund"): RENT,
    ("POST", "/returns/1/void"): OWNER,
    ("POST", "/payments/1/void"): OWNER,
    ("POST", "/sale-lines/1/void"): OWNER,
    ("GET", "/users"): OWNER,
    ("POST", "/users"): OWNER,
    ("PUT", "/users/1"): OWNER,
    ("POST", "/users/1/password"): OWNER,
    ("GET", "/me"): ANYONE,
    ("PUT", "/me"): ANYONE,
    ("GET", "/shop"): ANYONE,
    ("PUT", "/shop"): OWNER,
    ("GET", "/backups"): OWNER,
    ("POST", "/backups/run"): OWNER,
    ("POST", "/backups/disconnect"): OWNER,
    ("POST", "/backups/google/start"): OWNER,
    ("GET", "/backups/google/callback"): OWNER,
    ("POST", "/auth/password"): ANYONE,
}
PUBLIC = {("GET", "/health"), ("GET", "/auth/status"), ("POST", "/auth/setup"), ("POST", "/auth/login"), ("POST", "/auth/logout")}


def test_access_table_lists_every_endpoint(api_app):
    def shape(path):
        return "/".join("1" if part.startswith("<") else part for part in path.split("/"))

    served = {
        (method, shape(rule.rule.removeprefix(API)))
        for rule in api_app.url_map.iter_rules()
        for method in rule.methods - {"HEAD", "OPTIONS"}
    }
    assert served == set(ACCESS) | PUBLIC


@pytest.mark.parametrize("role", ROLES)
def test_each_role_reaches_only_its_endpoints(client, role):
    client.sign_in(role)
    for (method, path), allowed in ACCESS.items():
        status = client.call(method, path, {}).status_code
        assert (status != 403) == (role in allowed), f"{role} {method} {path} -> {status}"
        assert status < 500 and status != 401, f"{role} {method} {path} -> {status}"


def test_signed_out_requests_get_401_json(client):
    for method, path in ACCESS:
        assert error_of(client.call(method, path, {}), 401)["code"] == "unauthenticated", path


def test_changes_without_the_client_header_are_refused(owner):
    before = len(owner.read("/customers"))
    response = owner.call("POST", "/customers", {"name": "Forged"}, header=False)
    assert error_of(response, 403)["code"] == "bad_client"
    assert len(owner.read("/customers")) == before


def test_unknown_paths_and_records_are_json_404(owner):
    assert error_of(owner.get("/nowhere"), 404)["code"] == "not_found"
    assert error_of(owner.call("GET", "/rentals/9999"), 404)["code"] == "not_found"


def test_unexpected_errors_do_not_leak_details(api_app, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("secret internals")

    monkeypatch.setattr("app.api.customers.search_customers", broken)
    api_app.config["PROPAGATE_EXCEPTIONS"] = False
    client = api_app.test_client()
    client.sign_in("owner")
    response = client.call("GET", "/customers")
    assert error_of(response, 500)["code"] == "server_error"
    assert "secret" not in response.get_data(as_text=True)


def test_production_refuses_the_default_secret_key():
    class Production(TestConfig):
        PRODUCTION = True
        SECRET_KEY = "change-me"

    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        create_app(Production)
    assert Config.SESSION_COOKIE_HTTPONLY and Config.SESSION_COOKIE_SAMESITE == "Lax"


# ---- sign-in and staff -----------------------------------------------------------------------------------------


def test_first_run_setup_creates_the_owner_once(empty_app):
    client = empty_app.test_client()
    assert client.read("/auth/status") == {"setup_needed": True}
    fields = error_of(client.call("POST", "/auth/setup", {"username": "a b", "full_name": "", "password": "short"}))["fields"]
    assert set(fields) == {"username", "full_name", "password"}
    user = client.send("/auth/setup", {"username": "boss", "full_name": "The Boss", "password": "long-enough"})
    assert user["role"] == "owner" and "password_hash" not in user
    assert client.read("/me")["username"] == "boss"
    assert client.read("/auth/status") == {"setup_needed": False}
    again = client.call("POST", "/auth/setup", {"username": "x", "full_name": "X", "password": "long-enough"})
    assert error_of(again, 409)["code"] == "already_set_up"


def test_wrong_password_and_sign_out(client):
    for body in ({"username": "owner", "password": "nope"}, {"username": "ghost", "password": "x"}, {}):
        assert error_of(client.call("POST", "/auth/login", body))["code"] == "bad_credentials"
    client.sign_in("owner")
    client.send("/auth/logout", status=204)
    assert client.call("GET", "/me").status_code == 401


def test_staff_accounts_can_be_managed(api_app, owner):
    created = owner.send("/users", {"username": "nim", "full_name": "Nim", "role": "cashier", "password": "nim-secret"})
    clash = owner.call("POST", "/users", {"username": "NIM", "full_name": "N", "role": "cashier", "password": "nim-secret"})
    assert "username" in error_of(clash)["fields"]

    staff = api_app.test_client()
    staff.send("/auth/login", {"username": "nim", "password": "nim-secret"}, status=200)
    owner.send(f"/users/{created['id']}/password", {"password": "another-one"}, status=200)
    assert staff.call("GET", "/me").status_code == 401, "a password reset ends open sessions"

    staff.send("/auth/login", {"username": "nim", "password": "another-one"}, status=200)
    body = {"full_name": "Nim P", "role": "rental_clerk", "active": False}
    assert owner.send(f"/users/{created['id']}", body, method="PUT", status=200)["active"] is False
    assert staff.call("GET", "/me").status_code == 401, "deactivating ends open sessions"
    login = {"username": "nim", "password": "another-one"}
    assert staff.call("POST", "/auth/login", login).status_code == 400
    with api_app.app_context():
        assert {row.action for row in AuditLog.query.all()} == {"create_user", "reset_password", "update_user"}


def test_the_last_active_owner_cannot_be_removed(owner, ids):
    for change in ({"role": "cashier", "active": True}, {"role": "owner", "active": False}):
        response = owner.call("PUT", f"/users/{ids.owner}", {"full_name": "Owner", **change})
        assert "only active owner" in error_of(response)["message"]
    owner.send("/users", {"username": "two", "full_name": "Two", "role": "owner", "password": "second-owner"})
    owner.send(f"/users/{ids.owner}", {"full_name": "Owner", "role": "cashier", "active": True}, method="PUT", status=200)


def test_changing_your_own_password_keeps_you_signed_in(client):
    client.sign_in("cashier")
    wrong = {"current_password": "bad", "new_password": "brand-new-one"}
    assert "current_password" in error_of(client.call("POST", "/auth/password", wrong))["fields"]
    client.send("/auth/password", {"current_password": "cashier-pass", "new_password": "brand-new-one"}, status=200)
    assert client.read("/me")["username"] == "cashier"


# ---- customers -------------------------------------------------------------------------------------------------


def test_customer_create_validates_and_warns(owner):
    created = owner.send("/customers", {"name": "New", "phone": "0771234567", "id_number": "ID-100"})
    assert created["phone"] == "+94771234567"
    assert any("Possible duplicate of Test Customer" in text for text in created["warnings"])
    assert set(error_of(owner.call("POST", "/customers", {"name": "  "}))["fields"]) == {"name", "company_name", "phone"}
    assert "name" in error_of(owner.call("POST", "/customers", {"name": 5}))["fields"]


def test_customer_update_and_search(owner, ids):
    owner.send(f"/customers/{ids.customer}", {"name": "Renamed", "company_name": "Acme"}, method="PUT", status=200)
    assert [row["display_name"] for row in owner.read("/customers?q=acme")] == ["Renamed"]
    assert owner.read("/customers?q=zzz") == []


def test_storekeeper_never_sees_contact_details(client, ids):
    client.sign_in("storekeeper")
    text = client.call("GET", "/customers").get_data(as_text=True)
    assert "Test Customer" in text
    assert "555-0100" not in text and "ID-100" not in text


def test_a_customer_known_only_by_phone_is_not_named_by_it_to_the_storekeeper(owner):
    owner.send("/customers", {"phone": "0719998887"})
    owner.sign_in("storekeeper")
    assert "9998887" not in owner.call("GET", "/customers").get_data(as_text=True)


def test_customer_money_is_for_the_owner_only(client, ids):
    client.sign_in("cashier")
    client.send("/sales", {"customer_id": ids.customer, "payment_method": "credit", "items": [{"item_id": ids.item, "quantity": 1}]})
    seen = client.read(f"/customers/{ids.customer}")
    assert seen["outstanding_balance"] is None and seen["total_business"] is None and seen["credit_sales"] == []
    assert all(row["amount"] is None for row in seen["history"])
    client.sign_in("owner")
    seen = client.read(f"/customers/{ids.customer}")
    assert seen["outstanding_balance"] == "50.00"
    assert seen["credit_sales"][0]["balance"] == "50.00"
    assert {row["kind"] for row in seen["history"]} == {"sale", "rental"}


# ---- items -----------------------------------------------------------------------------------------------------


def test_item_lifecycle_and_stock_history(client):
    client.sign_in("storekeeper")
    item = client.send("/items", {"name": "Saw", "sale_price": "12.50", "rent_weekly_rate": "", "stock_on_hand": 3})
    assert item["sku"].startswith("ITEM-") and item["sale_price"] == "12.50" and item["rent_weekly_rate"] is None
    after = client.send(f"/items/{item['id']}/adjust", {"quantity_delta": -1, "department": "rental", "note": "Broken"}, status=200)
    assert after["stock_on_hand"] == 2
    history = client.read(f"/items/{item['id']}/movements")
    assert [(row["quantity_delta"], row["reason"]) for row in history["items"]] == [(-1, "adjustment"), (3, "opening_stock")]
    assert history["total"] == 2 and history["items"][0]["created_by"] == "Storekeeper"
    assert "insufficient stock" in error_of(client.call("POST", f"/items/{item['id']}/adjust", {"quantity_delta": -9}))["message"].lower()

    body = {**item, "name": "Hand saw", "active": False}
    assert client.send(f"/items/{item['id']}", body, method="PUT", status=200)["name"] == "Hand saw"
    clash = client.call("PUT", f"/items/{item['id']}", {**item, "sku": "drill-1"})
    assert "already exists" in error_of(clash)["message"]


@pytest.mark.parametrize("bad", ["abc", "-1", "NaN", "Infinity", "1.234", "99999999999", 1.5, True, []])
def test_bad_money_is_a_field_error(owner, bad):
    assert "sale_price" in error_of(owner.call("POST", "/items", {"name": "X", "sale_price": bad}))["fields"]


def test_item_search_treats_wildcards_as_text(owner):
    assert owner.read("/items?q=%25") == []
    assert len(owner.read("/items?q=drill")) == 1


# ---- sales -----------------------------------------------------------------------------------------------------


def test_cash_sale_is_paid_and_moves_stock(owner, ids):
    sale = owner.send("/sales", {"items": [{"item_id": ids.item, "quantity": 2}], "discount": "10"})
    assert (sale["subtotal"], sale["discount"], sale["total"], sale["balance"]) == ("100.00", "10.00", "90.00", "0.00")
    assert owner.read(f"/items/{ids.item}")["stock_on_hand"] == 2
    listed = owner.read("/sales?page_size=1")
    assert listed["total"] == 1 and listed["items"][0]["invoice_no"] == sale["invoice_no"]


def test_sale_errors_name_the_line(owner, ids):
    assert "items" in error_of(owner.call("POST", "/sales", {"items": []}))["fields"]
    body = {"items": [{"item_id": ids.item, "quantity": 0}]}
    assert "items.0.quantity" in error_of(owner.call("POST", "/sales", body))["fields"]
    body = {"items": [{"item_id": ids.item, "quantity": 50}]}
    assert "insufficient stock" in error_of(owner.call("POST", "/sales", body))["message"].lower()
    assert owner.read("/sales")["total"] == 0


def test_credit_sale_payments(api_app, owner, ids):
    line = [{"item_id": ids.item, "quantity": 1}]
    assert "customer_id" in error_of(owner.call("POST", "/sales", {"payment_method": "credit", "items": line}))["fields"]
    sale = owner.send("/sales", {"customer_id": ids.customer, "payment_method": "credit", "items": line})
    assert sale["balance"] == "50.00" and sale["payments"] == []
    path = f"/sales/{sale['id']}/payments"

    income = owner.read("/dashboard")["today"]["sales"]
    assert income == "0.00"
    assert owner.send(path, {"amount": "20.00", "method": "bank"})["balance"] == "30.00"
    assert owner.read("/dashboard")["today"]["sales"] == "20.00"
    assert "exceeds balance" in error_of(owner.call("POST", path, {"amount": "30.01"}))["message"]
    assert "amount" in error_of(owner.call("POST", path, {"amount": "0"}))["fields"]
    assert "method" in error_of(owner.call("POST", path, {"amount": "1", "method": "credit"}))["fields"]
    paid = owner.send(path, {"amount": "30.00"})
    assert paid["balance"] == "0.00"
    assert error_of(owner.call("POST", path, {"amount": "1"}))

    newest = paid["payments"][0]["id"]
    owner.send(f"/payments/{newest}/void", {"reason": "Typed twice"}, status=204)
    assert owner.read(f"/sales/{sale['id']}")["balance"] == "30.00"


# ---- rentals ---------------------------------------------------------------------------------------------------


def test_rental_create_keeps_the_time_zone(owner, ids):
    start = datetime.now(COLOMBO_OFFSET).replace(microsecond=0) - timedelta(hours=1)
    body = {
        "customer_id": ids.customer,
        "rented_out_at": start.isoformat(),
        "items": [{"item_id": ids.item, "quantity": 1}],
        "sale_lines": [{"item_id": ids.item, "quantity": 1, "unit_price": "45"}],
        "deposit_amount": "20",
        "site_address": "Site 1",
    }
    rental = owner.send("/rentals", body)
    assert rental["rented_out_at"] == start.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    assert rental["totals"]["sale_charges"] == "45.00"
    assert rental["deposits"][0]["remaining"] == "20.00"
    # Without an offset the time is shop time.
    naive = owner.send("/rentals", {**body, "rented_out_at": start.replace(tzinfo=None).isoformat(), "sale_lines": []})
    assert naive["rented_out_at"] == rental["rented_out_at"]


def test_rental_create_errors(owner, ids):
    now = datetime.now(timezone.utc)
    body = {"customer_id": ids.customer, "items": [{"item_id": ids.item, "quantity": 1}], "rented_out_at": now.isoformat()}
    late = {**body, "due_at": (now - timedelta(days=1)).isoformat()}
    assert "due_at" in error_of(owner.call("POST", "/rentals", late))["fields"]
    assert "rented_out_at" in error_of(owner.call("POST", "/rentals", {**body, "rented_out_at": "soon"}))["fields"]
    assert error_of(owner.call("POST", "/rentals", {**body, "customer_id": "nobody"}))["message"] == "Customer not found."


def test_return_then_pay_then_void(api_app, owner, ids):
    path = f"/rentals/{ids.rental}"
    lines = [{"rental_item_id": ids.line, "quantity": 1, "condition": "ok"}]
    rental = owner.send(f"{path}/returns", {"lines": lines, "note": "back"})
    assert rental["totals"]["billed"] == "20.00" and rental["totals"]["status"] == "returned_unpaid"
    assert "exceeds balance" in error_of(owner.call("POST", f"{path}/payments", {"amount": "21"}))["message"]
    rental = owner.send(f"{path}/payments", {"amount": "20", "method": "card"})
    assert rental["totals"]["status"] == "paid"

    assert "reason" in error_of(owner.call("POST", f"/payments/{rental['payments'][0]['id']}/void", {}))["fields"]
    owner.send(f"/payments/{rental['payments'][0]['id']}/void", {"reason": "duplicate"}, status=204)
    rental = owner.send(f"/returns/{rental['returns'][0]['id']}/void", {"reason": "wrong item"}, status=200)
    assert rental["totals"]["status"] == "active" and rental["returns"][0]["void_reason"] == "wrong item"
    with api_app.app_context():
        assert {"void_payment", "void_return"} <= {row.action for row in AuditLog.query.all()}


def test_activity_saves_both_or_neither(api_app, owner, ids):
    path = f"/rentals/{ids.rental}/activity"
    lines = [{"rental_item_id": ids.line, "quantity": 1}]
    assert "exceeds balance" in error_of(owner.call("POST", path, {"lines": lines, "amount": "999"}))["message"]
    with api_app.app_context():
        assert RentalReturn.query.count() == 0 and Payment.query.count() == 0
        assert db.session.get(Rental, ids.rental_pk).status == "active"
    rental = owner.send(path, {"lines": lines, "pay_full": True})
    assert rental["totals"]["paid"] == "20.00" and rental["totals"]["status"] == "paid"


def test_a_lost_item_is_charged_at_its_sale_price_unless_told_otherwise(owner, ids):
    lines = [{"rental_item_id": ids.line, "quantity": 1, "condition": "lost"}]
    rental = owner.send(f"/rentals/{ids.rental}/returns", {"lines": lines})
    assert rental["totals"]["damage_charges"] == "50.00"
    assert owner.read(f"/items/{ids.item}")["stock_on_hand"] == 4


def test_deposit_hold_apply_refund(owner, ids):
    path = f"/rentals/{ids.rental}/deposits"
    rental = owner.send(path, {"amount": "30"})
    deposit = rental["deposits"][0]["id"]
    assert rental["totals"]["paid"] == "0.00", "a held deposit is not a payment"
    rental = owner.send(f"/deposits/{deposit}/apply", {"amount": "10"}, status=200)
    assert rental["deposits"][0]["remaining"] == "20.00" and rental["totals"]["paid"] == "10.00"
    assert "reason" in error_of(owner.call("POST", f"/deposits/{deposit}/refund", {}))["fields"]
    rental = owner.send(f"/deposits/{deposit}/refund", {"reason": "Not needed"}, status=200)
    assert rental["deposits"][0]["remaining"] == "0.00"


def test_a_return_settles_the_deposit(owner, ids):
    owner.send(f"/rentals/{ids.rental}/deposits", {"amount": "30"})
    rental = owner.send(f"/rentals/{ids.rental}/returns", {"lines": [{"rental_item_id": ids.line, "quantity": 1}]})
    assert rental["totals"]["status"] == "paid"
    assert {p["kind"]: p["amount"] for p in rental["payments"]} == {
        "deposit_held": "30.00",
        "payment": "20.00",
        "deposit_refund": "-10.00",
    }


def test_status_filter_follows_the_live_status(api_app, owner, ids):
    """An applied deposit pays the bill without refreshing the stored status; the filter must still be right."""
    owner.send(f"/rentals/{ids.rental}/returns", {"lines": [{"rental_item_id": ids.line, "quantity": 1}]})
    rental = owner.send(f"/rentals/{ids.rental}/deposits", {"amount": "20"})
    owner.send(f"/deposits/{rental['deposits'][0]['id']}/apply", {"amount": "20"}, status=200)
    assert owner.read("/rentals?status=paid")["total"] == 1
    assert owner.read("/rentals?status=returned_unpaid")["total"] == 0


def test_rental_payment_cannot_be_on_credit(owner, ids):
    body = {"amount": "1", "method": "credit"}
    assert "method" in error_of(owner.call("POST", f"/rentals/{ids.rental}/payments", body))["fields"]


def test_sale_item_on_a_rental_and_its_void(owner, ids):
    before = owner.read(f"/customers/{ids.customer}")["outstanding_balance"]
    rental = owner.send(f"/rentals/{ids.rental}/sale-lines", {"item_id": ids.item, "quantity": 2})
    assert rental["sale_lines"][0]["line_total"] == "100.00"
    assert owner.read(f"/customers/{ids.customer}")["outstanding_balance"] == "100.00"
    owner.send(f"/sale-lines/{rental['sale_lines'][0]['id']}/void", {"reason": "Mistake"}, status=200)
    assert owner.read(f"/customers/{ids.customer}")["outstanding_balance"] == before


def test_overdue_rentals_reach_the_dashboard(api_app, owner, ids):
    assert owner.read("/dashboard/overdue-count") == {"count": 0}
    with api_app.app_context():
        rental = db.session.get(Rental, ids.rental_pk)
        rental.due_at = datetime.now(timezone.utc) - timedelta(days=1, hours=1)
        db.session.commit()
    board = owner.read("/dashboard")
    assert board["overdue"][0]["days_overdue"] == 1 and board["overdue"][0]["customer"]["phone"] == "555-0100"
    assert (board["rentals_out"], board["tools_out"]) == (1, 1)
    assert len(board["week"]["daily"]) == 7
    assert owner.read("/dashboard/overdue-count") == {"count": 1}
    assert owner.read("/rentals?status=overdue")["total"] == 1
    owner.sign_in("storekeeper")
    assert owner.read("/dashboard")["overdue"][0]["customer"]["phone"] is None
