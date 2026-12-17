from decimal import Decimal

from flask import Blueprint, abort, flash, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.item import Item
from app.models.stock_movement import StockMovement
from app.services.auth import roles_required
from app.services.inventory import adjust_stock, StockError

bp = Blueprint("inventory", __name__)


@bp.route("/")
@roles_required("storekeeper", "cashier", "rental_clerk")
def list_items():
    q = (request.args.get("q") or "").strip()
    query = Item.query.order_by(Item.name)
    if q:
        like = f"%{q}%"
        query = query.filter((Item.name.ilike(like)) | (Item.sku.ilike(like)))
    items = query.all()
    return render_template("inventory/list.html", items=items, q=q)


@bp.route("/new", methods=["GET", "POST"])
@roles_required("storekeeper")
def new_item():
    if request.method == "POST":
        try:
            initial_stock = int(request.form.get("stock_on_hand") or 0)
            if initial_stock < 0:
                raise ValueError("Stock cannot be negative")
            item = Item(
                sku=(request.form.get("sku") or "").strip(),
                name=(request.form.get("name") or "").strip(),
                description=(request.form.get("description") or "").strip() or None,
                sale_price=Decimal(request.form.get("sale_price") or "0"),
                rent_daily_rate=Decimal(request.form.get("rent_daily_rate") or "0"),
                rent_weekly_rate=Decimal(request.form["rent_weekly_rate"]) if request.form.get("rent_weekly_rate") else None,
                rent_monthly_rate=Decimal(request.form["rent_monthly_rate"]) if request.form.get("rent_monthly_rate") else None,
                deposit_amount=Decimal(request.form.get("deposit_amount") or "0"),
                stock_on_hand=0,
                can_sell=bool(request.form.get("can_sell")),
                can_rent=bool(request.form.get("can_rent")),
                active=True,
            )
            if not item.sku or not item.name:
                raise ValueError("SKU and name are required")
            db.session.add(item)
            db.session.flush()
            if initial_stock > 0:
                from app.services.inventory import apply_stock_movement
                apply_stock_movement(
                    item_id=item.id,
                    quantity_delta=initial_stock,
                    reason=StockMovement.REASON_PURCHASE,
                    department=StockMovement.DEPT_SALES,
                    created_by_id=current_user.id,
                    ref_type="initial_stock",
                    ref_id=item.id,
                    note="Initial stock",
                )
            db.session.commit()
            flash("Item created.", "success")
            return redirect(url_for("inventory.list_items"))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("inventory/form.html", item=None)


@bp.route("/<int:item_id>/edit", methods=["GET", "POST"])
@roles_required("storekeeper")
def edit_item(item_id):
    item = db.session.get(Item, item_id) or abort(404)
    if request.method == "POST":
        try:
            item.sku = (request.form.get("sku") or "").strip()
            item.name = (request.form.get("name") or "").strip()
            item.description = (request.form.get("description") or "").strip() or None
            item.sale_price = Decimal(request.form.get("sale_price") or "0")
            item.rent_daily_rate = Decimal(request.form.get("rent_daily_rate") or "0")
            item.rent_weekly_rate = Decimal(request.form["rent_weekly_rate"]) if request.form.get("rent_weekly_rate") else None
            item.rent_monthly_rate = Decimal(request.form["rent_monthly_rate"]) if request.form.get("rent_monthly_rate") else None
            item.deposit_amount = Decimal(request.form.get("deposit_amount") or "0")
            item.can_sell = bool(request.form.get("can_sell"))
            item.can_rent = bool(request.form.get("can_rent"))
            item.active = bool(request.form.get("active"))
            if not item.sku or not item.name:
                raise ValueError("SKU and name are required")
            db.session.commit()
            flash("Item updated.", "success")
            return redirect(url_for("inventory.list_items"))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("inventory/form.html", item=item)


@bp.route("/<int:item_id>/adjust", methods=["GET", "POST"])
@roles_required("storekeeper")
def adjust(item_id):
    item = db.session.get(Item, item_id) or abort(404)
    if request.method == "POST":
        try:
            delta = int(request.form.get("quantity_delta") or 0)
            department = request.form.get("department") or StockMovement.DEPT_SALES
            note = (request.form.get("note") or "").strip()
            adjust_stock(
                item_id=item.id,
                quantity_delta=delta,
                department=department,
                created_by_id=current_user.id,
                note=note,
            )
            flash("Stock adjusted.", "success")
            return redirect(url_for("inventory.list_items"))
        except (StockError, ValueError) as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("inventory/adjust.html", item=item)
