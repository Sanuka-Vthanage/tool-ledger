from flask import Blueprint, jsonify, request
from flask_login import current_user

from app.api import serializers
from app.api.parsing import PAYMENT_METHODS, SALE_METHODS, Body, page_of
from app.api.records import find
from app.models.customer import Customer
from app.models.item import Item
from app.models.sale import Sale
from app.services.auth import roles_required
from app.services.sales import create_sale, record_sale_payment
from app.services.search import search_sales

bp = Blueprint("sales", __name__, url_prefix="/sales")


@bp.get("")
@roles_required("cashier")
def list_sales():
    rows = search_sales(request.args.get("q"), limit=None)
    return jsonify(page_of(rows, lambda row: serializers.sale_summary(row, current_user)))


@bp.post("")
@roles_required("cashier")
def create():
    body = Body()
    customer_id = body.record("customer_id", Customer, required=False)
    method = body.choice("payment_method", SALE_METHODS, default="cash")
    discount = body.money("discount", default=0)
    note = body.text("note", max_length=255)
    reference = body.reference()
    lines = [
        {"item_id": row.record("item_id", Item), "quantity": row.integer("quantity", minimum=1)}
        for row in body.rows("items", required=True)
    ]
    if method == "credit" and customer_id is None:
        body.fail("customer_id", "Choose a customer for a credit sale.")
    body.done()
    sale = create_sale(
        customer_id=customer_id,
        items=lines,
        payment_method=method,
        created_by_id=current_user.id,
        note=note,
        discount=discount,
        reference=reference,
    )
    return jsonify(serializers.sale(sale, current_user)), 201


@bp.get("/<public_id>")
@roles_required("cashier")
def detail(public_id):
    return jsonify(serializers.sale(find(Sale, public_id), current_user))


@bp.post("/<public_id>/payments")
@roles_required("cashier")
def pay(public_id):
    sale = find(Sale, public_id)
    body = Body()
    amount = body.money("amount", required=True, positive=True)
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    note = body.text("note", max_length=500)
    paid_by = body.paid_by()
    reference = body.reference()
    body.done()
    record_sale_payment(
        sale_id=sale.id,
        amount=amount,
        method=method,
        created_by_id=current_user.id,
        note=note,
        paid_by=paid_by,
        reference=reference,
    )
    return jsonify(serializers.sale(sale, current_user)), 201
