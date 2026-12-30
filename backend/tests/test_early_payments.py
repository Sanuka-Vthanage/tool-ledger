"""Money taken before the tools are back, who came, and payment references."""

from datetime import datetime, timedelta, timezone

import pytest


def message(response):
    assert response.status_code == 400, response.get_data(as_text=True)
    return response.get_json()["error"]["message"]


@pytest.fixture()
def rental(owner, ids):
    """Two tools at Rs. 10 a day on their own lines, taken a day and a half ago: Rs. 20 each when returned now."""
    start = datetime.now(timezone.utc) - timedelta(days=1, hours=12)
    return owner.send(
        "/rentals",
        {
            "customer_id": ids.customer,
            "rented_out_at": start.isoformat(),
            "items": [{"item_id": ids.item, "quantity": 1}, {"item_id": ids.item, "quantity": 1}],
            "taken_by": " Nimal ",
        },
    )


def back(rental, *which):
    return [{"rental_item_id": rental["items"][index]["id"], "quantity": 1} for index in which]


def test_early_money_is_used_as_tools_come_back(owner, rental):
    path = f"/rentals/{rental['id']}"
    now = owner.send(f"{path}/payments", {"amount": "30"})["totals"]
    assert (now["balance"], now["credit"], now["status"]) == ("-30.00", "30.00", "active")

    now = owner.send(f"{path}/returns", {"lines": back(rental, 0)})["totals"]
    assert (now["credit"], now["status"]) == ("10.00", "partially_returned")

    now = owner.send(f"{path}/returns", {"lines": back(rental, 1)})["totals"]
    assert (now["balance"], now["credit"], now["status"]) == ("10.00", "0.00", "returned_unpaid")

    assert "exceeds balance" in message(owner.call("POST", f"{path}/payments", {"amount": "10.01"}))
    assert owner.send(f"{path}/payments", {"amount": "10"})["totals"]["status"] == "paid"


def test_pay_full_takes_only_what_the_credit_does_not_cover(owner, rental):
    path = f"/rentals/{rental['id']}"
    owner.send(f"{path}/payments", {"amount": "30"})
    after = owner.send(f"{path}/activity", {"lines": back(rental, 0, 1), "pay_full": True})
    assert [p["amount"] for p in after["payments"]] == ["30.00", "10.00"]
    assert after["totals"]["status"] == "paid"


def test_leftover_credit_is_given_back_once_and_can_be_voided(owner, rental):
    path = f"/rentals/{rental['id']}"
    refund = f"{path}/refund-credit"
    before = owner.read("/dashboard")["today"]["total"]
    assert before == "0.00"
    owner.send(f"{path}/payments", {"amount": "100"})
    assert "every tool" in message(owner.call("POST", refund, {}))

    owner.send(f"{path}/returns", {"lines": back(rental, 0, 1)})
    after = owner.send(refund, {"method": "bank", "reference": "88213", "paid_by": "Sunil"})
    given = after["payments"][-1]
    assert (given["kind"], given["amount"], given["reference"], given["paid_by"]) == ("refund", "-60.00", "88213", "Sunil")
    assert (after["totals"]["paid"], after["totals"]["credit"], after["totals"]["status"]) == ("40.00", "0.00", "paid")
    assert owner.read("/dashboard")["today"]["total"] == "40.00"
    assert "no credit" in message(owner.call("POST", refund, {}))

    owner.send(f"/payments/{given['id']}/void", {"reason": "not given"}, status=204)
    assert owner.read(path)["totals"]["credit"] == "60.00"
    assert owner.read("/dashboard")["today"]["total"] == "100.00"


def test_early_money_is_used_before_the_deposit_and_pays_for_goods(owner, ids, rental):
    path = f"/rentals/{rental['id']}"
    owner.send(f"{path}/deposits", {"amount": "50", "paid_by": "Nimal"})
    owner.send(f"{path}/sale-lines", {"item_id": ids.item, "quantity": 1})
    paid = owner.send(f"{path}/payments", {"amount": "70", "method": "bank", "reference": "77", "paid_by": "Sunil"})
    parts = [p for p in paid["payments"] if p["kind"] == "payment"]
    assert [(p["department"], p["amount"], p["reference"], p["paid_by"]) for p in parts] == [
        ("sales", "50.00", "77", "Sunil"),
        ("rental", "20.00", "77", "Sunil"),
    ]
    after = owner.send(f"{path}/returns", {"lines": back(rental, 0, 1)})
    # Billed 50 + 40, paid 70: the deposit covers 20 and the other 30 goes back.
    assert after["totals"]["status"] == "paid" and after["totals"]["credit"] == "0.00"
    assert after["payments"][-1]["kind"] == "deposit_refund" and after["payments"][-1]["amount"] == "-30.00"


def test_credit_from_voided_goods_is_taken_off_sales_income(owner, ids, rental):
    path = f"/rentals/{rental['id']}"
    sold = owner.send(f"{path}/sale-lines", {"item_id": ids.item, "quantity": 1})
    owner.send(f"{path}/payments", {"amount": "50"})
    owner.send(f"{path}/activity", {"lines": back(rental, 0, 1), "pay_full": True})
    owner.send(f"/sale-lines/{sold['sale_lines'][0]['id']}/void", {"reason": "brought back"}, status=200)
    owner.send(f"{path}/refund-credit")
    today = owner.read("/dashboard")["today"]
    assert (today["rental"], today["sales"]) == ("40.00", "0.00")


def test_who_came_is_kept_and_suggested_for_that_customer_only(owner, ids, rental):
    path = f"/rentals/{rental['id']}"
    assert rental["taken_by"] == "Nimal"
    after = owner.send(f"{path}/activity", {"lines": back(rental, 0), "pay_full": True, "person": "Sunil", "method": "card", "reference": "A1"})
    assert after["returns"][0]["returned_by"] == "Sunil"
    assert (after["payments"][0]["paid_by"], after["payments"][0]["reference"]) == ("Sunil", "A1")
    after = owner.send(f"{path}/returns", {"lines": back(rental, 1), "returned_by": "nimal"})
    assert after["returns"][1]["returned_by"] == "nimal"

    line = [{"item_id": ids.item, "quantity": 1}]
    sale = owner.send("/sales", {"customer_id": ids.customer, "payment_method": "credit", "items": line})
    paid = owner.send(f"/sales/{sale['id']}/payments", {"amount": "5", "method": "bank", "paid_by": "Ruwan", "reference": "B2"})
    assert (paid["payments"][0]["paid_by"], paid["payments"][0]["reference"]) == ("Ruwan", "B2")

    assert owner.read(f"/customers/{ids.customer}/people") == ["Ruwan", "nimal", "Sunil"]
    other = owner.send("/customers", {"name": "Someone else"})
    assert owner.read(f"/customers/{other['id']}/people") == []


def test_a_sale_keeps_its_reference_and_long_names_are_refused(owner, ids, rental):
    sale = owner.send("/sales", {"payment_method": "card", "reference": "4411", "items": [{"item_id": ids.item, "quantity": 1}]})
    assert sale["payments"][0]["reference"] == "4411"
    response = owner.call("POST", f"/rentals/{rental['id']}/payments", {"amount": "5", "paid_by": "x" * 121})
    assert "paid_by" in response.get_json()["error"]["fields"]
