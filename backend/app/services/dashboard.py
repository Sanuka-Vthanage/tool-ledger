"""What the dashboard shows besides takings and overdue rentals. All of it is worked out on request; nothing is stored."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.extensions import db
from app.models.item import Item
from app.models.rental import Rental, RentalItem
from app.models.rental_events import Payment, RentalReturn
from app.models.sale import Sale
from app.services.income import get_income_report
from app.services.invoices import COLOMBO, as_utc, colombo_date
from app.services.rental_pricing import money
from app.services.sales import get_sale_balance

ZERO = money(Decimal("0.00"))
DUE_SOON_DAYS = 7
POPULAR_DAYS = 30


def get_comparison(now=None):
    """Takings of yesterday, and of last week up to the same weekday, to set this week's against."""
    now = as_utc(now) or datetime.now(timezone.utc)
    week_ago = now - timedelta(days=7)
    until = colombo_date(week_ago).isoformat()
    last_week = get_income_report(week_ago)["week"]["daily"]
    return {
        "yesterday": get_income_report(now - timedelta(days=1))["today"]["total"],
        "last_week_so_far": money(sum((row["total"] for row in last_week if row["date"] <= until), ZERO)),
    }


def get_till(now=None):
    """Money that changed hands today by method. Unlike income it has deposits in it, held and given back."""
    today = colombo_date(now)
    start = datetime(today.year, today.month, today.day, tzinfo=COLOMBO).astimezone(timezone.utc)
    till = {"cash": ZERO, "card": ZERO, "bank": ZERO}
    rows = Payment.query.filter(
        Payment.voided.is_(False),
        Payment.paid_at >= start,
        Payment.paid_at < start + timedelta(days=1),
        # A deposit put towards the bill was received when it was first held.
        db.or_(Payment.kind != Payment.KIND_PAYMENT, Payment.source_payment_id.is_(None)),
    )
    for payment in rows:
        if payment.method in till:
            till[payment.method] = money(till[payment.method] + money(payment.amount))
    return till


def get_due_soon(summaries, now=None):
    """(rental, summary) of tools due back within a week, the soonest first. Overdue ones have their own list."""
    now = as_utc(now) or datetime.now(timezone.utc)
    until = now + timedelta(days=DUE_SOON_DAYS)
    due = [
        (rental, summary)
        for rental, summary in summaries
        if summary["items_out"] > 0 and rental.due_at is not None and now <= as_utc(rental.due_at) <= until
    ]
    return sorted(due, key=lambda pair: as_utc(pair[0].due_at))


def get_top_owing(summaries, limit=6):
    """(customer, amount) of those who owe the most, on rentals and on credit sales together."""
    owed = {}
    for rental, summary in summaries:
        if summary["balance"] > ZERO:
            owed[rental.customer] = owed.get(rental.customer, ZERO) + summary["balance"]
    for sale in Sale.query.filter(Sale.status == Sale.STATUS_COMPLETED, Sale.customer_id.isnot(None)):
        balance = get_sale_balance(sale)["balance"]
        if balance > ZERO:
            owed[sale.customer] = owed.get(sale.customer, ZERO) + balance
    return sorted(owed.items(), key=lambda pair: pair[1], reverse=True)[:limit]


def get_popular_tools(now=None, limit=5):
    """(item, how many went out) over the last month, the most rented first."""
    now = as_utc(now) or datetime.now(timezone.utc)
    taken = db.func.sum(RentalItem.quantity)
    return (
        db.session.query(Item, taken)
        .join(RentalItem, RentalItem.item_id == Item.id)
        .join(Rental, RentalItem.rental_id == Rental.id)
        .filter(Rental.rented_out_at >= now - timedelta(days=POPULAR_DAYS), Rental.status != Rental.STATUS_CANCELLED)
        .group_by(Item.id)
        .order_by(taken.desc(), Item.name)
        .limit(limit)
        .all()
    )


def get_low_stock(limit=6):
    """Goods for sale at or below their own low stock level. Tools only for rent are left out: they come back."""
    return (
        Item.query.filter(Item.active.is_(True), Item.can_sell.is_(True), Item.stock_on_hand <= Item.low_stock_level)
        .order_by(Item.stock_on_hand, Item.name)
        .limit(limit)
        .all()
    )


def get_recent_activity(*, rentals, sales, limit=8):
    """The latest things done, newest first, from the parts of the shop the viewer may open."""
    events = []

    def add(kind, at, area, record, amount, row):
        events.append(
            {
                "kind": kind,
                "at": as_utc(at),
                "area": area,
                "record": record,
                "amount": amount,
                "by": row.created_by.full_name if row.created_by else None,
            }
        )

    def latest(query, column):
        return query.order_by(column.desc()).limit(limit)

    if rentals:
        for rental in latest(Rental.query, Rental.created_at):
            add("rental", rental.created_at, "rentals", rental, None, rental)
        for event in latest(RentalReturn.query.filter(RentalReturn.voided.is_(False)), RentalReturn.created_at):
            add("return", event.created_at, "rentals", event.rental, None, event)
    if sales:
        for sale in latest(Sale.query, Sale.created_at):
            add("sale", sale.created_at, "sales", sale, money(sale.total), sale)

    areas = [column.isnot(None) for column, seen in ((Payment.rental_id, rentals), (Payment.sale_id, sales)) if seen]
    if areas:
        payments = Payment.query.outerjoin(Sale, Payment.sale_id == Sale.id).filter(
            db.or_(*areas),
            Payment.voided.is_(False),
            Payment.amount != ZERO,
            db.or_(Payment.kind != Payment.KIND_PAYMENT, Payment.source_payment_id.is_(None)),
            # Money taken at the counter is already in the line of the sale itself.
            db.or_(Payment.sale_id.is_(None), Payment.rental_id.isnot(None), Sale.payment_method == "credit"),
        )
        # One payment can be saved in two parts, for rent and for goods, so twice as many are read and joined up.
        parts = {}
        for payment in payments.order_by(Payment.created_at.desc()).limit(limit * 2):
            parts.setdefault(payment.allocation_group_id or payment.id, []).append(payment)
        for group in parts.values():
            first = group[0]
            area, record = ("rentals", first.rental) if first.rental_id else ("sales", first.sale)
            add(first.kind, first.created_at, area, record, money(sum((money(p.amount) for p in group), ZERO)), first)

    events.sort(key=lambda event: event["at"], reverse=True)
    return events[:limit]
