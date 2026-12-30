from flask import Blueprint, jsonify
from flask_login import current_user

from app.api import serializers
from app.api.serializers import money, when
from app.models.rental import Rental
from app.services.auth import roles_required
from app.services.dashboard import (
    get_comparison,
    get_due_soon,
    get_low_stock,
    get_popular_tools,
    get_recent_activity,
    get_till,
    get_top_owing,
)
from app.services.income import get_income_report, get_owed_summary
from app.services.rentals import get_overdue_rentals, get_rental_summary

bp = Blueprint("dashboard", __name__, url_prefix="/dashboard")


def _split(row):
    return {key: money(row[key]) for key in ("rental", "sales", "total")}


@bp.get("")
@roles_required("cashier", "rental_clerk", "storekeeper")
def dashboard():
    income = get_income_report()
    owed = get_owed_summary()
    pairs = [(rental, get_rental_summary(rental)) for rental in Rental.query.all()]
    summaries = [summary for _, summary in pairs]
    before = get_comparison()
    role = current_user.role
    # What each customer owes in all is for the owner only, as on the customer's page.
    owing = get_top_owing(pairs) if role == "owner" else None
    week = income["week"]
    return jsonify(
        {
            "today": {"date": income["today"]["date"], **_split(income["today"])},
            "week": {
                "start": week["start"],
                "end": week["end"],
                **_split(week),
                "daily": [
                    {"date": row["date"], **_split(row)} for row in sorted(week["daily"], key=lambda r: r["date"])
                ],
            },
            "yesterday": money(before["yesterday"]),
            "last_week_so_far": money(before["last_week_so_far"]),
            "till": {method: money(amount) for method, amount in get_till().items()},
            "due_soon": [
                {
                    "id": rental.public_id,
                    "invoice_no": rental.invoice_no,
                    "customer": serializers.customer_ref(rental.customer, current_user),
                    "due_at": when(rental.due_at),
                    "items_out": summary["items_out"],
                }
                for rental, summary in get_due_soon(pairs)
            ],
            "owing": owing
            and [
                {"customer": serializers.customer_ref(customer, current_user), "amount": money(amount)}
                for customer, amount in owing
            ],
            "popular": [
                {"id": item.public_id, "name": item.name, "taken": int(taken), "stock_on_hand": item.stock_on_hand}
                for item, taken in get_popular_tools()
            ],
            "low_stock": [
                {
                    "id": item.public_id,
                    "name": item.name,
                    "sku": item.sku,
                    "stock_on_hand": item.stock_on_hand,
                    "low_stock_level": item.low_stock_level,
                }
                for item in get_low_stock()
            ],
            "activity": [
                {
                    "kind": event["kind"],
                    "at": when(event["at"]),
                    "area": event["area"],
                    "id": event["record"].public_id,
                    "invoice_no": event["record"].invoice_no,
                    "customer": event["record"].customer.display_name if event["record"].customer else None,
                    "amount": money(event["amount"]),
                    "by": event["by"],
                }
                for event in get_recent_activity(
                    rentals=role in ("owner", "rental_clerk"), sales=role in ("owner", "cashier")
                )
            ],
            "owed": {"total": money(owed["total"]), "overdue": money(owed["overdue"])},
            "rentals_out": sum(1 for summary in summaries if summary["items_out"] > 0),
            "tools_out": sum(summary["items_out"] for summary in summaries),
            "returned_unpaid": sum(1 for summary in summaries if summary["status"] == Rental.STATUS_RETURNED_UNPAID),
            "overdue": [
                {
                    "id": entry["rental"].public_id,
                    "invoice_no": entry["rental"].invoice_no,
                    "customer": serializers.customer_ref(entry["customer"], current_user),
                    "due_at": when(entry["due_at"]),
                    "days_overdue": entry["days_overdue"],
                    "items_out": entry["items_out"],
                    "balance": money(entry["summary"]["balance"]),
                    "running_charge": money(entry["summary"]["running_charge"]),
                }
                for entry in get_overdue_rentals()
            ],
        }
    )


@bp.get("/overdue-count")
@roles_required("cashier", "rental_clerk", "storekeeper")
def overdue_count():
    return jsonify({"count": len(get_overdue_rentals())})
