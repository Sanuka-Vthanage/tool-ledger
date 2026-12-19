from flask import Blueprint, render_template

from app.models.rental import Rental
from app.services.auth import roles_required
from app.services.income import get_income_report, get_owed_summary
from app.services.rentals import get_overdue_rentals

bp = Blueprint("reports", __name__)


@bp.route("/")
@roles_required("cashier", "rental_clerk", "storekeeper")
def index():
    rentals_active = Rental.query.filter_by(status=Rental.STATUS_ACTIVE).count()
    rentals_returned_unpaid = Rental.query.filter(
        Rental.status.in_([Rental.STATUS_RETURNED_UNPAID, "returned"])
    ).count()
    return render_template(
        "reports/index.html",
        income=get_income_report(),
        owed=get_owed_summary(),
        rentals_active=rentals_active,
        rentals_returned_unpaid=rentals_returned_unpaid,
        overdue_rentals=get_overdue_rentals(),
    )
