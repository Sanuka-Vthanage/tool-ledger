from flask import Blueprint, abort, flash, jsonify, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.customer import Customer
from app.services.auth import roles_required
from app.services.customers import (
    CustomerValidationError,
    create_customer,
    get_customer_profile,
    search_customers,
    update_customer,
)

bp = Blueprint("customers", __name__)


def _form_data(form):
    return {
        "title": form.get("title"),
        "name": form.get("name"),
        "id_number": form.get("id_number"),
        "address": form.get("address"),
        "phone": form.get("phone"),
        "whatsapp": form.get("whatsapp"),
        "company_name": form.get("company_name"),
        "company_address": form.get("company_address"),
        "site_address": form.get("site_address"),
        "notes": form.get("notes"),
        "whatsapp_same_as_phone": form.get("whatsapp_same_as_phone") == "1",
        "site_same_as_customer_address": form.get("site_same_as_customer_address") == "1",
    }


def _flash_warnings(warnings):
    for warning in warnings.get("duplicate", []):
        flash(
            f"Possible duplicate: matches existing customer {warning['display_name']} "
            f"({', '.join(warning['reasons'])}) :: {warning['url']}",
            "warning",
        )
    for key in ("phone", "whatsapp"):
        if warnings.get(key):
            flash(warnings[key], "warning")


@bp.route("/")
@roles_required("cashier", "rental_clerk", "storekeeper")
def list_customers():
    q = (request.args.get("q") or "").strip()
    return render_template("customers/list.html", customers=search_customers(q), q=q)


@bp.route("/new", methods=["GET", "POST"])
@roles_required("cashier", "rental_clerk")
def new_customer():
    errors = {}
    form = {}
    if request.method == "POST":
        form = request.form
        try:
            customer, warnings = create_customer(**_form_data(request.form))
            _flash_warnings(warnings)
            flash(f"Customer #{customer.id} created.", "success")
            return redirect(url_for("customers.list_customers"))
        except CustomerValidationError as e:
            errors = e.errors
            flash(next(iter(e.errors.values())), "danger")
    return render_template(
        "customers/form.html",
        customer=None,
        titles=Customer.TITLES,
        errors=errors,
        form=form,
    )


@bp.route("/api/new", methods=["POST"])
@roles_required("cashier", "rental_clerk")
def create_customer_json():
    payload = request.get_json(silent=True) or {}
    try:
        customer, warnings = create_customer(
            title=payload.get("title"),
            name=payload.get("name"),
            phone=payload.get("phone"),
            id_number=payload.get("id_number"),
            notes=payload.get("notes"),
            whatsapp_same_as_phone=False,
            site_same_as_customer_address=False,
        )
    except CustomerValidationError as e:
        return jsonify({"errors": e.errors}), 400
    return (
        jsonify(
            {
                "id": customer.id,
                "display_name": customer.display_name,
                "name": customer.name,
                "title": customer.title,
                "phone": customer.phone,
                "id_number": customer.id_number,
                "warnings": warnings,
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
    errors = {}
    form = {}
    if request.method == "POST":
        form = request.form
        try:
            _, warnings = update_customer(customer_id, **_form_data(request.form))
            _flash_warnings(warnings)
            flash("Customer updated.", "success")
            return redirect(url_for("customers.list_customers"))
        except CustomerValidationError as e:
            errors = e.errors
            flash(next(iter(e.errors.values())), "danger")
        except ValueError as e:
            flash(str(e), "danger")
    return render_template(
        "customers/form.html",
        customer=customer,
        titles=Customer.TITLES,
        errors=errors,
        form=form,
    )
