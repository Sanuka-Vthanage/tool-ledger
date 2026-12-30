from flask import Blueprint, abort, jsonify, request
from flask_login import current_user

from app.api import serializers
from app.api.parsing import PAYMENT_METHODS, SALE_METHODS, Body, page_of
from app.extensions import db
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
    customer_id = body.integer("customer_id", required=False)
    method = body.choice("payment_method", SALE_METHODS, default="cash")
    discount = body.money("discount", default=0)
    note = body.text("note", max_length=255)
    reference = body.reference()
    lines = [
        {"item_id": row.integer("item_id"), "quantity": row.integer("quantity", minimum=1)}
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


@bp.get("/<int:sale_id>")
@roles_required("cashier")
def detail(sale_id):
    return jsonify(serializers.sale(db.session.get(Sale, sale_id) or abort(404), current_user))


@bp.post("/<int:sale_id>/payments")
@roles_required("cashier")
def pay(sale_id):
    sale = db.session.get(Sale, sale_id) or abort(404)
    body = Body()
    amount = body.money("amount", required=True, positive=True)
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    note = body.text("note", max_length=500)
    paid_by = body.paid_by()
    reference = body.reference()
    body.done()
    record_sale_payment(
        sale_id=sale_id,
        amount=amount,
        method=method,
        created_by_id=current_user.id,
        note=note,
        paid_by=paid_by,
        reference=reference,
    )
    return jsonify(serializers.sale(sale, current_user)), 201
