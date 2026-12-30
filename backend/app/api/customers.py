from flask import Blueprint, abort, jsonify, request
from flask_login import current_user

from app.api import serializers
from app.api.parsing import Body
from app.api.serializers import money, when
from app.extensions import db
from app.models.customer import Customer
from app.services.auth import roles_required
from app.services.customers import create_customer, get_customer_profile, get_people, search_customers, update_customer

bp = Blueprint("customers", __name__, url_prefix="/customers")

TEXT_FIELDS = (
    "title",
    "name",
    "id_number",
    "address",
    "phone",
    "whatsapp",
    "company_name",
    "company_address",
    "site_address",
    "notes",
)


def _fields():
    body = Body()
    fields = {name: body.text(name, max_length=2000) for name in TEXT_FIELDS}
    body.done()
    return fields


def _with_warnings(customer, warnings):
    messages = [
        f"Possible duplicate of {match['display_name']} (same {' and '.join(match['reasons'])})."
        for match in warnings.get("duplicate", [])
    ]
    messages.extend(warnings[key] for key in ("phone", "whatsapp") if warnings.get(key))
    return {**serializers.customer(customer, current_user), "warnings": messages}


@bp.get("")
@roles_required("cashier", "rental_clerk", "storekeeper")
def list_customers():
    rows = search_customers(request.args.get("q"))
    return jsonify([serializers.customer(row, current_user) for row in rows])


@bp.post("")
@roles_required("cashier", "rental_clerk")
def create():
    return jsonify(_with_warnings(*create_customer(**_fields()))), 201


@bp.put("/<int:customer_id>")
@roles_required("cashier", "rental_clerk")
def update(customer_id):
    db.session.get(Customer, customer_id) or abort(404)
    return jsonify(_with_warnings(*update_customer(customer_id, **_fields())))


@bp.get("/<int:customer_id>/people")
@roles_required("cashier", "rental_clerk")
def people(customer_id):
    db.session.get(Customer, customer_id) or abort(404)
    return jsonify(get_people(customer_id))


@bp.get("/<int:customer_id>")
@roles_required("cashier", "rental_clerk")
def profile(customer_id):
    db.session.get(Customer, customer_id) or abort(404)
    # Money totals are for the owner only, so they are left out of the response for everyone else.
    show_money = current_user.role == "owner"
    data = get_customer_profile(customer_id, show_financials=show_money)

    def amount(value):
        return money(value) if show_money else None

    return jsonify(
        {
            **serializers.customer(data["customer"], current_user),
            "show_financials": show_money,
            "outstanding_balance": amount(data["outstanding_balance"]),
            "total_business": amount(data["total_business"]),
            "rental_count": data["rental_count"],
            "sale_count": len(data["sales"]),
            "last_activity": when(data["last_activity"]),
            "active_rentals": [
                {
                    "id": rental.id,
                    "invoice_no": rental.invoice_no,
                    "status": summary["status"],
                    "overdue": summary["overdue"],
                    "overdue_days": summary["overdue_days"],
                    "due_at": when(rental.due_at),
                    "items_out": summary["items_out"],
                    "running_charge": amount(summary["running_charge"]),
                }
                for rental, summary in data["active_rentals"]
            ],
            "credit_sales": [
                {
                    "id": sale.id,
                    "invoice_no": sale.invoice_no,
                    "created_at": when(sale.created_at),
                    "total": money(balance["total"]),
                    "paid": money(balance["paid"]),
                    "balance": money(balance["balance"]),
                }
                for sale, balance in (data["credit_sales"] if show_money else [])
            ],
            "history": sorted(
                [
                    {
                        "kind": "rental",
                        "id": rental.id,
                        "invoice_no": rental.invoice_no,
                        "at": when(rental.created_at),
                        "status": summary["status"],
                        "amount": amount(summary["billed"]),
                    }
                    for rental, summary in data["rental_summaries"]
                ]
                + [
                    {
                        "kind": "sale",
                        "id": sale.id,
                        "invoice_no": sale.invoice_no,
                        "at": when(sale.created_at),
                        "status": sale.status,
                        "amount": amount(balance["total"]),
                    }
                    for sale, balance in data["sale_summaries"]
                ],
                key=lambda entry: entry["at"],
                reverse=True,
            ),
        }
    )
