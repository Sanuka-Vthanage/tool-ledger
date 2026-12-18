from flask import Blueprint, abort, flash, jsonify, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.customer import Customer
from app.services.auth import roles_required
from app.services.customers import (
    CustomerValidationError,
    create_customer,
    get_customer_profile,
    update_customer,
)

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
        try:
            customer = create_customer(
                name=request.form.get("name"),
                phone=request.form.get("phone"),
                id_number=request.form.get("id_number"),
                notes=request.form.get("notes"),
            )
            flash(f"Customer #{customer.id} created.", "success")
            return redirect(url_for("customers.list_customers"))
        except CustomerValidationError as e:
            flash(e.errors.get("name", "Invalid customer details."), "danger")
    return render_template("customers/form.html", customer=None)


@bp.route("/api/new", methods=["POST"])
@roles_required("cashier", "rental_clerk")
def create_customer_json():
    payload = request.get_json(silent=True) or {}
    try:
        customer = create_customer(
            name=payload.get("name"),
            phone=payload.get("phone"),
            id_number=payload.get("id_number"),
            notes=payload.get("notes"),
        )
    except CustomerValidationError as e:
        return jsonify({"errors": e.errors}), 400
    return (
        jsonify(
            {
                "id": customer.id,
                "name": customer.name,
                "phone": customer.phone,
                "id_number": customer.id_number,
            }
        ),
        201,
    )


@bp.route("/<int:customer_id>")
@roles_required("cashier", "rental_clerk")
def profile(customer_id):
    customer = db.session.get(Customer, customer_id) or abort(404)
    profile_data = get_customer_profile(
        customer.id,
        show_financials=current_user.role == "owner",
    )
    return render_template("customers/profile.html", profile=profile_data)


@bp.route("/<int:customer_id>/edit", methods=["GET", "POST"])
@roles_required("cashier", "rental_clerk")
def edit_customer(customer_id):
    customer = db.session.get(Customer, customer_id) or abort(404)
    if request.method == "POST":
        try:
            update_customer(
                customer_id,
                name=request.form.get("name"),
                phone=request.form.get("phone"),
                id_number=request.form.get("id_number"),
                notes=request.form.get("notes"),
            )
            flash("Customer updated.", "success")
            return redirect(url_for("customers.list_customers"))
        except CustomerValidationError as e:
            flash(e.errors.get("name", "Invalid customer details."), "danger")
        except ValueError as e:
            flash(str(e), "danger")
    return render_template("customers/form.html", customer=customer)
