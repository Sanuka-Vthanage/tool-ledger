"""Sessions, sign-in limits, public ids and what the API says when something is refused."""

import re
from datetime import datetime, timedelta, timezone

import pytest

from app import create_app
from app.extensions import db
from app.models.session import LoginAttempt, UserSession
from app.services import login_limits
from config import TestConfig

LOGIN = "/auth/login"
OWNER = {"username": "owner", "password": "owner-pass"}
WRONG = {"username": "owner", "password": "nope"}
COOKIE = "toolledger_session"


def error_of(response, status):
    assert response.status_code == status, response.get_data(as_text=True)
    return response.get_json()["error"]


def age(app, **changes):
    with app.app_context():
        UserSession.query.update({name: datetime.now(timezone.utc) - ago for name, ago in changes.items()})
        db.session.commit()


# ---- sessions --------------------------------------------------------------------------------------------------


def test_a_copied_cookie_stops_working_after_sign_out(api_app, owner):
    thief = api_app.test_client()
    thief.set_cookie(COOKIE, owner.get_cookie(COOKIE).value)
    assert thief.read("/me")["username"] == "owner"
    owner.send("/auth/logout", status=204)
    assert error_of(thief.call("GET", "/me"), 401)["code"] == "session_expired"
    assert error_of(thief.call("GET", "/me"), 401)["code"] == "unauthenticated", "it is said once"


@pytest.mark.parametrize(
    "changes", [{"last_seen_at": timedelta(hours=2, minutes=1)}, {"created_at": timedelta(hours=12, minutes=1)}]
)
def test_sessions_end_when_idle_or_too_old(api_app, owner, changes):
    age(api_app, **changes)
    assert error_of(owner.call("GET", "/me"), 401)["code"] == "session_expired"


def test_use_keeps_a_session_open_but_background_refreshes_do_not(api_app, owner):
    def last_seen_minutes_ago():
        with api_app.app_context():
            seen = UserSession.query.one().last_seen_at.replace(tzinfo=timezone.utc)
        return round((datetime.now(timezone.utc) - seen).total_seconds() / 60)

    age(api_app, last_seen_at=timedelta(minutes=90))
    assert owner.get("/api/v1/me", headers={"X-Idle": "1"}).status_code == 200
    assert last_seen_minutes_ago() == 90
    owner.read("/me")
    assert last_seen_minutes_ago() == 0


def test_changing_a_password_ends_the_other_sessions(api_app, owner):
    other = api_app.test_client()
    other.sign_in("owner")
    owner.send("/auth/password", {"current_password": "owner-pass", "new_password": "a-new-password"}, status=200)
    assert owner.read("/me")["username"] == "owner"
    assert other.call("GET", "/me").status_code == 401


def test_tokens_are_not_stored_as_they_are(api_app, owner):
    with owner.session_transaction() as cookie, api_app.app_context():
        assert UserSession.query.one().token_hash != cookie["token"]


# ---- sign-in limits --------------------------------------------------------------------------------------------


def test_guessing_a_password_is_stopped_for_that_account_only(api_app, client):
    for _ in range(login_limits.PER_ACCOUNT):
        assert error_of(client.call("POST", LOGIN, WRONG), 400)["code"] == "bad_credentials"
    blocked = client.call("POST", LOGIN, OWNER)
    assert error_of(blocked, 429) == {
        "code": "too_many_attempts", "message": "Too many attempts. Try again in 15 minutes.", "fields": {},
    }
    assert 0 < int(blocked.headers["Retry-After"]) <= 900
    client.send(LOGIN, {"username": "cashier", "password": "cashier-pass"}, status=200)

    with api_app.app_context():
        LoginAttempt.query.update({"created_at": datetime.now(timezone.utc) - timedelta(minutes=16)})
        db.session.commit()
    client.send(LOGIN, OWNER, status=200)


def test_signing_in_clears_earlier_mistakes(client):
    for _ in range(3):
        for _ in range(login_limits.PER_ACCOUNT - 1):
            error_of(client.call("POST", LOGIN, WRONG), 400)
        client.send(LOGIN, OWNER, status=200)


def test_one_address_cannot_try_many_accounts(client):
    for n in range(login_limits.PER_ADDRESS):
        error_of(client.call("POST", LOGIN, {"username": f"user{n}", "password": "x"}), 400)
    error_of(client.call("POST", LOGIN, OWNER), 429)


def test_the_current_password_cannot_be_guessed_either(owner):
    body = {"current_password": "bad", "new_password": "brand-new-one"}
    for _ in range(login_limits.PER_ACCOUNT):
        error_of(owner.call("POST", "/auth/password", body), 400)
    error_of(owner.call("POST", "/auth/password", body), 429)


def test_the_visitors_address_comes_only_from_trusted_proxies():
    def seen(proxies):
        class Behind(TestConfig):
            TRUSTED_PROXIES = proxies

        app = create_app(Behind)
        app.add_url_rule("/ip", view_func=lambda: __import__("flask").request.remote_addr)
        return app.test_client().get("/ip", headers={"X-Forwarded-For": "6.6.6.6, 1.2.3.4"}).get_data(as_text=True)

    assert seen(0) == "127.0.0.1"
    assert seen(1) == "1.2.3.4", "what the visitor made up is ignored"


# ---- ids and refusals ------------------------------------------------------------------------------------------


def test_addresses_use_random_ids(owner, ids):
    for path, public_id in (("rentals", ids.rental), ("customers", ids.customer), ("items", ids.item)):
        assert re.fullmatch(r"[A-Za-z0-9]{16}", public_id)
        assert owner.read(f"/{path}/{public_id}")["id"] == public_id
        for wrong in ("1", "99999999999999999999", "a%00b", "x" * 500):
            assert error_of(owner.call("GET", f"/{path}/{wrong}"), 404)["code"] == "not_found"


def test_stock_history_links_with_public_ids(owner, ids):
    sale = owner.send("/sales", {"items": [{"item_id": ids.item, "quantity": 1}]})
    rows = owner.read(f"/items/{ids.item}/movements")["items"]
    assert {(row["ref_type"], row["ref_id"]) for row in rows} == {("sale", sale["id"]), ("rental", ids.rental)}


@pytest.mark.parametrize("bad", [1, "1", "nobody", {"a": 1}, True])
def test_unknown_records_in_a_body_are_field_errors(owner, ids, bad):
    body = {"customer_id": bad, "items": [{"item_id": bad, "quantity": 1}]}
    assert set(error_of(owner.call("POST", "/sales", body), 400)["fields"]) == {"customer_id", "items.0.item_id"}


def test_ids_too_large_for_the_database_are_refused(owner, ids):
    huge = 2**31
    for path in (f"/payments/{huge}/void", f"/returns/{huge}/void", f"/deposits/{huge}/refund"):
        error_of(owner.call("POST", path, {"reason": "x"}), 404)
    error_of(owner.call("PUT", f"/users/{huge}", {}), 404)
    line = {"rental_item_id": huge, "quantity": 1}
    response = owner.call("POST", f"/rentals/{ids.rental}/returns", {"lines": [line]})
    assert "lines.0.rental_item_id" in error_of(response, 400)["fields"]
    assert owner.read(f"/items/{ids.item}/movements?page=99999999999999999999")["items"] == []


def test_text_the_database_cannot_hold_is_a_field_error(owner):
    assert "name" in error_of(owner.call("POST", "/customers", {"name": "a\x00b"}), 400)["fields"]
