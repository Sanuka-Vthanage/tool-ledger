from decimal import Decimal

from flask import Blueprint, abort, flash, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.sale import Sale
from app.services.auth import roles_required
from app.services.sales import create_sale
from app.services.search import search_sales

bp = Blueprint("sales", __name__)


@bp.route("/")
@roles_required("cashier")
def list_sales():
    q = (request.args.get("q") or "").strip()
    sales = search_sales(q)
    return render_template("sales/list.html", sales=sales, q=q)


@bp.route("/new", methods=["GET", "POST"])
@roles_required("cashier")
def new_sale():
    customers = Customer.query.order_by(Customer.name).all()
    items = Item.query.filter_by(active=True, can_sell=True).order_by(Item.name).all()
    selected_customer_id = request.args.get("customer_id", type=int)
    if request.method == "POST":
        try:
            item_ids = request.form.getlist("item_id")
            quantities = request.form.getlist("quantity")
            lines = []
            for item_id, qty in zip(item_ids, quantities):
                if item_id and qty:
                    q = int(qty)
                    if q > 0:
                        lines.append({"item_id": int(item_id), "quantity": q})
            sale = create_sale(
                customer_id=request.form.get("customer_id") or None,
                items=lines,
                payment_method=request.form.get("payment_method") or "cash",
                created_by_id=current_user.id,
                note=(request.form.get("note") or "").strip() or None,
                discount=Decimal(request.form.get("discount") or "0"),
            )
            flash(f"Sale #{sale.id} recorded.", "success")
            return redirect(url_for("sales.detail", sale_id=sale.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
            selected_customer_id = request.form.get("customer_id", type=int)
    return render_template(
        "sales/new.html",
        customers=customers,
        items=items,
        selected_customer_id=selected_customer_id,
    )


@bp.route("/<int:sale_id>")
@roles_required("cashier")
def detail(sale_id):
    sale = db.session.get(Sale, sale_id) or abort(404)
    return render_template("sales/detail.html", sale=sale)
