from flask import Blueprint, jsonify
from flask_login import current_user

from app.api import serializers
from app.api.serializers import money, when
from app.models.rental import Rental
from app.services.auth import roles_required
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
    summaries = [get_rental_summary(rental) for rental in Rental.query.all()]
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
            "owed": {"total": money(owed["total"]), "overdue": money(owed["overdue"])},
            "rentals_out": sum(1 for summary in summaries if summary["items_out"] > 0),
            "tools_out": sum(summary["items_out"] for summary in summaries),
            "returned_unpaid": sum(1 for summary in summaries if summary["status"] == Rental.STATUS_RETURNED_UNPAID),
            "overdue": [
                {
                    "id": entry["rental"].id,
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
