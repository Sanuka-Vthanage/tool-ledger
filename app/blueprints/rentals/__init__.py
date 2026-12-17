from datetime import datetime
from decimal import Decimal

from flask import Blueprint, flash, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.services.auth import roles_required
from app.services.rentals import create_rental, mark_rental_paid, return_rental

bp = Blueprint("rentals", __name__)


def _parse_dt(value):
    if not value:
        return None
    return datetime.strptime(value, "%Y-%m-%dT%H:%M")


@bp.route("/")
@roles_required("rental_clerk")
def list_rentals():
    status = request.args.get("status")
    query = Rental.query.order_by(Rental.created_at.desc())
    if status:
        query = query.filter_by(status=status)
    rentals = query.limit(200).all()
    return render_template("rentals/list.html", rentals=rentals, status=status)


@bp.route("/new", methods=["GET", "POST"])
@roles_required("rental_clerk")
def new_rental():
    customers = Customer.query.order_by(Customer.name).all()
    items = Item.query.filter_by(active=True, can_rent=True).order_by(Item.name).all()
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
            rental = create_rental(
                customer_id=int(request.form["customer_id"]),
                items=lines,
                rented_out_at=_parse_dt(request.form.get("rented_out_at")),
                due_at=_parse_dt(request.form.get("due_at")),
                created_by_id=current_user.id,
                note=(request.form.get("note") or "").strip() or None,
            )
            flash(f"Rental #{rental.id} created (Active).", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("rentals/new.html", customers=customers, items=items)


@bp.route("/<int:rental_id>")
@roles_required("rental_clerk")
def detail(rental_id):
    rental = db.session.get_or_404(Rental, rental_id)
    return render_template("rentals/detail.html", rental=rental)


@bp.route("/<int:rental_id>/return", methods=["GET", "POST"])
@roles_required("rental_clerk")
def return_rental_route(rental_id):
    rental = db.session.get_or_404(Rental, rental_id)
    if request.method == "POST":
        try:
            return_rental(
                rental_id=rental.id,
                returned_at=_parse_dt(request.form.get("returned_at")),
                created_by_id=current_user.id,
                damage_fee=Decimal(request.form.get("damage_fee") or "0"),
                note=(request.form.get("note") or "").strip() or None,
            )
            flash("Rental marked as returned.", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("rentals/return.html", rental=rental)


@bp.route("/<int:rental_id>/pay", methods=["POST"])
@roles_required("rental_clerk")
def pay_rental(rental_id):
    rental = db.session.get_or_404(Rental, rental_id)
    try:
        mark_rental_paid(
            rental_id=rental.id,
            payment_method=request.form.get("payment_method") or "cash",
            created_by_id=current_user.id,
        )
        flash("Rental marked as paid.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=rental.id))
