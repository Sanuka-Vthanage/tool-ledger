import pytest

from app.models.audit import AuditLog


def test_shop_details_come_from_the_environment_until_saved(api_app, owner):
    api_app.config.update(SHOP_NAME="Env Shop", SHOP_ADDRESS="", SHOP_PHONE="011")
    assert owner.read("/shop") == {"name": "Env Shop", "address": None, "phone": "011"}
    saved = {"name": "Perera Tools", "address": "1 Galle Road\nColombo", "phone": None}
    for _ in range(2):
        assert owner.send("/shop", {**saved, "phone": " "}, method="PUT", status=200) == saved
    assert owner.read("/shop") == saved, "an emptied field stays empty"
    with api_app.app_context():
        assert AuditLog.query.filter_by(action="update_shop").count() == 2


@pytest.mark.parametrize("bad", [{"name": " "}, {"name": "x" * 121}])
def test_a_shop_needs_a_usable_name(owner, bad):
    response = owner.call("PUT", "/shop", bad)
    assert response.status_code == 400 and "name" in response.get_json()["error"]["fields"]


def test_anyone_can_change_their_own_name_and_nothing_else(client):
    client.sign_in("cashier")
    after = client.send("/me", {"full_name": " Cass Till ", "role": "owner", "username": "boss"}, method="PUT", status=200)
    assert (after["full_name"], after["role"], after["username"]) == ("Cass Till", "cashier", "cashier")
    assert client.read("/me")["full_name"] == "Cass Till"
    response = client.call("PUT", "/me", {"full_name": ""})
    assert response.status_code == 400 and "full_name" in response.get_json()["error"]["fields"]
