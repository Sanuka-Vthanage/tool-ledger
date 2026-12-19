from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db
from app.models.customer import Customer
from app.models.rental import Rental
from app.models.sale import Sale
from app.services.rentals import as_utc, get_rental_summary
from app.services.sales import get_sale_balance, is_unpaid_credit_sale
from app.services.rental_pricing import money

ZERO = money(Decimal("0.00"))


def normalize_id_number(value):
    return "".join((value or "").split()).upper()


def search_customers(q):
    query = Customer.query.order_by(Customer.name)
    needle = (q or "").strip()
    if not needle:
        return query.all()
    like = f"%{needle}%"
    sql_matches = query.filter(
        Customer.name.ilike(like) | Customer.phone.ilike(like)
    ).all()
    normalized = normalize_id_number(needle)
    id_matches = [
        customer
        for customer in query.all()
        if normalized and normalized in normalize_id_number(customer.id_number)
    ]
    matches = {customer.id: customer for customer in [*sql_matches, *id_matches]}
    return sorted(matches.values(), key=lambda customer: customer.name)


class CustomerValidationError(ValueError):
    def __init__(self, errors):
        self.errors = errors
        super().__init__("; ".join(errors.values()))


def _sort_dt(value):
    return as_utc(value) or datetime.min.replace(tzinfo=timezone.utc)


def validate_customer_fields(*, name, phone=None, id_number=None, notes=None):
    errors = {}
    name = (name or "").strip()
    phone = (phone or "").strip() or None
    id_number = (id_number or "").strip() or None
    notes = (notes or "").strip() or None

    if not name:
        errors["name"] = "Name is required."
    elif len(name) > 120:
        errors["name"] = "Name is too long."
    if phone and len(phone) > 40:
        errors["phone"] = "Phone is too long."
    if id_number and len(id_number) > 60:
        errors["id_number"] = "ID number is too long."

    if errors:
        raise CustomerValidationError(errors)

    return {"name": name, "phone": phone, "id_number": id_number, "notes": notes}


def create_customer(*, name, phone=None, id_number=None, notes=None):
    data = validate_customer_fields(name=name, phone=phone, id_number=id_number, notes=notes)
    customer = Customer(**data)
    db.session.add(customer)
    db.session.commit()
    return customer


def update_customer(customer_id, *, name, phone=None, id_number=None, notes=None):
    data = validate_customer_fields(name=name, phone=phone, id_number=id_number, notes=notes)
    customer = db.session.get(Customer, int(customer_id))
    if customer is None:
        raise ValueError("customer not found")
    for field, value in data.items():
        setattr(customer, field, value)
    db.session.commit()
    return customer


def get_customer_profile(customer_id, *, show_financials=False):
    customer = db.session.get(Customer, int(customer_id))
    if customer is None:
        raise ValueError("customer not found")

    rentals = sorted(customer.rentals, key=lambda rental: _sort_dt(rental.created_at), reverse=True)
    sales = sorted(customer.sales, key=lambda sale: _sort_dt(sale.created_at), reverse=True)
    rental_summaries = [(rental, get_rental_summary(rental)) for rental in rentals]
    sale_summaries = [(sale, get_sale_balance(sale)) for sale in sales]

    active_rentals = [
        (rental, summary)
        for rental, summary in rental_summaries
        if summary["status"] in (Rental.STATUS_ACTIVE, Rental.STATUS_PARTIALLY_RETURNED)
    ]
    credit_sales = [
        (sale, balance)
        for sale, balance in sale_summaries
        if is_unpaid_credit_sale(sale, balance)
    ]

    rental_outstanding = money(sum((max(ZERO, summary["balance"]) for _, summary in rental_summaries), ZERO))
    sale_outstanding = money(sum((balance["balance"] for _, balance in credit_sales), ZERO))
    outstanding_balance = money(rental_outstanding + sale_outstanding)

    total_business = money(
        sum((summary["billed"] for _, summary in rental_summaries), ZERO)
        + sum(
            (balance["total"] for sale, balance in sale_summaries if sale.status != Sale.STATUS_CANCELLED),
            ZERO,
        )
    )

    activity_times = [customer.created_at]
    for rental in rentals:
        activity_times.extend(
            [rental.created_at, rental.rented_out_at, rental.returned_at, rental.paid_at]
        )
        activity_times.extend(event.created_at for event in rental.returns)
        activity_times.extend(payment.paid_at for payment in rental.payments)
    for sale in sales:
        activity_times.extend([sale.created_at, sale.paid_at])
        activity_times.extend(payment.paid_at for payment in sale.payments)
    last_activity = max((as_utc(value) for value in activity_times if value), default=None)

    history = [
        {
            "kind": "Rental",
            "ref": f"Rental #{rental.id}",
            "at": _sort_dt(rental.created_at),
            "status": summary["status"],
            "amount": summary["billed"],
            "rental_id": rental.id,
        }
        for rental, summary in rental_summaries
    ]
    history.extend(
        {
            "kind": "Sale",
            "ref": f"Sale #{sale.id}",
            "at": _sort_dt(sale.created_at),
            "status": sale.status,
            "amount": balance["total"],
            "sale_id": sale.id,
        }
        for sale, balance in sale_summaries
    )
    history.sort(key=lambda entry: entry["at"], reverse=True)

    return {
        "customer": customer,
        "rentals": rentals,
        "sales": sales,
        "rental_summaries": rental_summaries,
        "sale_summaries": sale_summaries,
        "active_rentals": active_rentals,
        "credit_sales": credit_sales,
        "outstanding_balance": outstanding_balance,
        "total_business": total_business,
        "rental_count": len(rentals),
        "last_activity": last_activity,
        "history": history,
        "show_financials": show_financials,
    }
