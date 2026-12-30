from flask import Blueprint, abort, jsonify, request
from flask_login import current_user

from app.api import serializers
from app.api.parsing import Body, paging
from app.extensions import db
from app.models.item import Item
from app.models.stock_movement import StockMovement
from app.services.auth import roles_required
from app.services.inventory import adjust_stock, create_item, list_movements, update_item

bp = Blueprint("items", __name__, url_prefix="/items")


def _fields(body):
    return {
        "sku": body.text("sku", max_length=60),
        "name": body.text("name", max_length=160, required=True),
        "description": body.text("description", max_length=2000),
        "sale_price": body.money("sale_price", default=0),
        "rent_daily_rate": body.money("rent_daily_rate", default=0),
        "rent_weekly_rate": body.money("rent_weekly_rate"),
        "rent_monthly_rate": body.money("rent_monthly_rate"),
        "deposit_amount": body.money("deposit_amount", default=0),
        "can_sell": body.flag("can_sell", True),
        "can_rent": body.flag("can_rent", True),
    }


@bp.get("")
@roles_required("storekeeper", "cashier", "rental_clerk")
def list_items():
    query = Item.query.order_by(Item.name, Item.id)
    q = (request.args.get("q") or "").strip()
    if q:
        query = query.filter(Item.name.icontains(q, autoescape=True) | Item.sku.icontains(q, autoescape=True))
    return jsonify([serializers.item(row) for row in query.all()])


@bp.post("")
@roles_required("storekeeper")
def create():
    body = Body()
    fields = _fields(body)
    stock = body.integer("stock_on_hand", minimum=0, required=False, default=0)
    body.done()
    item, warnings = create_item(**fields, stock_on_hand=stock, created_by_id=current_user.id)
    return jsonify({**serializers.item(item), "warnings": warnings}), 201


@bp.get("/<int:item_id>")
@roles_required("storekeeper", "cashier", "rental_clerk")
def detail(item_id):
    return jsonify(serializers.item(db.session.get(Item, item_id) or abort(404)))


@bp.put("/<int:item_id>")
@roles_required("storekeeper")
def update(item_id):
    db.session.get(Item, item_id) or abort(404)
    body = Body()
    fields = _fields(body)
    fields["active"] = body.flag("active", True)
    if not fields["sku"]:
        body.fail("sku", "This is required.")
    body.done()
    return jsonify(serializers.item(update_item(item_id, **fields)))


@bp.post("/<int:item_id>/adjust")
@roles_required("storekeeper")
def adjust(item_id):
    item = db.session.get(Item, item_id) or abort(404)
    body = Body()
    delta = body.integer("quantity_delta")
    department = body.choice("department", (StockMovement.DEPT_SALES, StockMovement.DEPT_RENTAL), default="sales")
    note = body.text("note", max_length=255)
    if delta == 0:
        body.fail("quantity_delta", "Enter a number other than zero.")
    body.done()
    adjust_stock(
        item_id=item_id, quantity_delta=delta, department=department, created_by_id=current_user.id, note=note
    )
    return jsonify(serializers.item(item))


@bp.get("/<int:item_id>/movements")
@roles_required("storekeeper", "cashier", "rental_clerk")
def movements(item_id):
    db.session.get(Item, item_id) or abort(404)
    page, size = paging()
    rows, total = list_movements(item_id, limit=size, offset=(page - 1) * size)
    return jsonify(
        {"items": [serializers.movement(row) for row in rows], "total": total, "page": page, "page_size": size}
    )
