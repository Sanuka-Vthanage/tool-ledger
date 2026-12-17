from flask import Blueprint, abort, flash, redirect, render_template, request, url_for

from app.extensions import db
from app.models.customer import Customer
from app.services.auth import roles_required

bp = Blueprint("customers", __name__)


@bp.route("/")
@roles_required("cashier", "rental_clerk", "storekeeper")
def list_customers():
    q = (request.args.get("q") or "").strip()
    query = Customer.query.order_by(Customer.name)
    if q:
        like = f"%{q}%"
        query = query.filter((Customer.name.ilike(like)) | (Customer.phone.ilike(like)))
    return render_template("customers/list.html", customers=query.all(), q=q)


@bp.route("/new", methods=["GET", "POST"])
@roles_required("cashier", "rental_clerk")
def new_customer():
    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        if not name:
            flash("Name is required.", "danger")
        else:
            c = Customer(
                name=name,
                phone=(request.form.get("phone") or "").strip() or None,
                id_number=(request.form.get("id_number") or "").strip() or None,
                notes=(request.form.get("notes") or "").strip() or None,
            )
            db.session.add(c)
            db.session.commit()
            flash("Customer created.", "success")
            return redirect(url_for("customers.list_customers"))
    return render_template("customers/form.html", customer=None)


@bp.route("/<int:customer_id>/edit", methods=["GET", "POST"])
@roles_required("cashier", "rental_clerk")
def edit_customer(customer_id):
    customer = db.session.get(Customer, customer_id) or abort(404)
    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        if not name:
            flash("Name is required.", "danger")
        else:
            customer.name = name
            customer.phone = (request.form.get("phone") or "").strip() or None
            customer.id_number = (request.form.get("id_number") or "").strip() or None
            customer.notes = (request.form.get("notes") or "").strip() or None
            db.session.commit()
            flash("Customer updated.", "success")
            return redirect(url_for("customers.list_customers"))
    return render_template("customers/form.html", customer=customer)
