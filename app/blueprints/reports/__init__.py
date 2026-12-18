from flask import Blueprint, render_template
from sqlalchemy import func

from app.extensions import db
from app.models.rental import Rental
from app.models.sale import Sale
from app.services.auth import roles_required
from app.services.rentals import get_overdue_rentals

bp = Blueprint("reports", __name__)


@bp.route("/")
@roles_required("cashier", "rental_clerk", "storekeeper")
def index():
    sales_total = db.session.query(func.coalesce(func.sum(Sale.total), 0)).filter(Sale.status == "completed").scalar()
    rentals_active = Rental.query.filter_by(status=Rental.STATUS_ACTIVE).count()
    rentals_returned_unpaid = Rental.query.filter(
        Rental.status.in_([Rental.STATUS_RETURNED_UNPAID, "returned"])
    ).count()
    overdue_rentals = get_overdue_rentals()
    return render_template(
        "reports/index.html",
        sales_total=sales_total,
        rentals_active=rentals_active,
        rentals_returned_unpaid=rentals_returned_unpaid,
        overdue_rentals=overdue_rentals,
    )
