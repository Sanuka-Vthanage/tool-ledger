from calendar import day_name
from datetime import timedelta
from decimal import Decimal

from flask import current_app

from app.models.rental import Rental
from app.models.rental_events import Payment
from app.models.sale import Sale
from app.services.invoices import COLOMBO, as_utc, colombo_date
from app.services.rentals import get_overdue_rentals, get_rental_summary
from app.services.sales import get_sale_balance

ZERO = Decimal("0.00")


def _money(value):
    return Decimal(str(value or ZERO)).quantize(Decimal("0.01"))


def _department(payment):
    if payment.department:
        return payment.department
    if payment.sale_id:
        return "sales"
    if payment.rental_id:
        return "rental"
    return "rental"


def _week_start(today):
    setting = current_app.config.get("WEEK_START", 0)
    if isinstance(setting, str):
        names = {name.lower(): index for index, name in enumerate(day_name)}
        setting = names.get(setting.lower(), 0)
    try:
        weekday = int(setting) % 7
    except (TypeError, ValueError):
        weekday = 0
    return today - timedelta(days=(today.weekday() - weekday) % 7)


def get_income_report(now=None):
    today = colombo_date(now)
    week_start = _week_start(today)
    week_end = week_start + timedelta(days=6)
    dates = [week_start + timedelta(days=offset) for offset in range(7)]

    by_date = {
        day: {"date": day.isoformat(), "rental": ZERO, "sales": ZERO, "total": ZERO}
        for day in dates
    }
    for payment in Payment.query.filter(
        Payment.voided.is_(False),
        Payment.kind.in_(Payment.BILL_KINDS),
        Payment.paid_at.isnot(None),
    ).all():
        amount = _money(payment.amount)
        # Zero marks a credit sale. Refunds are negative and lower the day they were given.
        if amount == ZERO:
            continue
        payment_date = as_utc(payment.paid_at).astimezone(COLOMBO).date()
        if payment_date not in by_date:
            continue
        department = _department(payment)
        key = "sales" if department == "sales" else "rental"
        by_date[payment_date][key] = _money(by_date[payment_date][key] + amount)
        by_date[payment_date]["total"] = _money(by_date[payment_date]["total"] + amount)

    daily = [by_date[day] for day in sorted(dates, key=lambda d: (d == today, d), reverse=True)]
    today_row = by_date[today]
    week_rental = _money(sum((row["rental"] for row in by_date.values()), ZERO))
    week_sales = _money(sum((row["sales"] for row in by_date.values()), ZERO))

    return {
        "timezone": "Asia/Colombo",
        "today": {
            "date": today.isoformat(),
            "rental": today_row["rental"],
            "sales": today_row["sales"],
            "total": today_row["total"],
        },
        "week": {
            "start": week_start.isoformat(),
            "end": week_end.isoformat(),
            "rental": week_rental,
            "sales": week_sales,
            "total": _money(week_rental + week_sales),
            "daily": daily,
        },
    }


def get_owed_summary(now=None):
    total = ZERO
    overdue = ZERO
    overdue_entries = get_overdue_rentals(now)
    overdue_by_rental = {entry["rental"].id: entry for entry in overdue_entries}

    for rental in Rental.query.all():
        balance = get_rental_summary(rental, now)["balance"]
        if balance <= ZERO:
            continue
        total = _money(total + balance)
        if rental.id in overdue_by_rental:
            overdue = _money(overdue + balance)

    completed_sales = Sale.query.filter(Sale.status == Sale.STATUS_COMPLETED).all()
    for sale in completed_sales:
        balance = get_sale_balance(sale)["balance"]
        if balance > ZERO:
            total = _money(total + balance)

    return {"total": _money(total), "overdue": _money(overdue)}


def income_payments_query():
    return Payment.query.filter(
        Payment.voided.is_(False),
        Payment.kind.in_(Payment.BILL_KINDS),
        Payment.amount != ZERO,
    )
