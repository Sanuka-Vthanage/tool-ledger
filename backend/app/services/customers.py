from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db
from app.models.customer import Customer
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from app.models.sale import Sale
from app.services.rentals import as_utc, get_rental_summary
from app.services.sales import get_sale_balance, is_unpaid_credit_sale
from app.services.rental_pricing import money

ZERO = money(Decimal("0.00"))


def get_people(customer_id, limit=20):
    """Names of people who came for this customer before, the latest first."""
    of_customer = Rental.customer_id == customer_id
    seen = (
        db.session.query(Rental.taken_by, Rental.created_at)
        .filter(of_customer, Rental.taken_by.isnot(None))
        .all()
        + db.session.query(RentalReturn.returned_by, RentalReturn.created_at)
        .join(Rental)
        .filter(of_customer, RentalReturn.returned_by.isnot(None), RentalReturn.voided.is_(False))
        .all()
        + db.session.query(Payment.paid_by, Payment.created_at)
        .outerjoin(Rental, Payment.rental_id == Rental.id)
        .outerjoin(Sale, Payment.sale_id == Sale.id)
        .filter(
            db.or_(of_customer, Sale.customer_id == customer_id),
            Payment.paid_by.isnot(None),
            Payment.voided.is_(False),
        )
        .all()
    )
    names = {}
    for name, _ in sorted(seen, key=lambda row: as_utc(row[1]), reverse=True):
        names.setdefault(name.casefold(), name)
    return list(names.values())[:limit]


class CustomerValidationError(ValueError):
    def __init__(self, errors):
        self.errors = errors
        super().__init__("; ".join(errors.values()))


def normalize_id_number(value):
    return "".join((value or "").split()).upper()


def normalize_phone(value):
    raw = (value or "").strip()
    if not raw:
        return None
    has_plus = raw.startswith("+")
    cleaned = "".join(ch for ch in raw if ch.isdigit())
    if not cleaned:
        return raw
    if has_plus:
        cleaned = "+" + cleaned
    if cleaned.startswith("00") and len(cleaned) > 2:
        cleaned = "+" + cleaned[2:]
    if cleaned.startswith("0") and len(cleaned) == 10:
        cleaned = "+94" + cleaned[1:]
    if cleaned.startswith("94") and len(cleaned) == 11:
        cleaned = "+" + cleaned
    return cleaned


def phone_warning(value):
    phone = (value or "").strip()
    if not phone:
        return None
    if phone.startswith("+94") and len(phone) == 12 and phone[1:].isdigit():
        return None
    if phone.startswith("0") and len(phone) == 10 and phone.isdigit():
        return None
    if phone.startswith("+") and 8 <= len(phone) <= 16 and phone[1:].isdigit():
        return None
    if phone.isdigit() and 7 <= len(phone) <= 15:
        return None
    return "Phone number looks unusual; it was saved as entered."


def _sort_dt(value):
    return as_utc(value) or datetime.min.replace(tzinfo=timezone.utc)


def _duplicate_query(*, id_number=None, phone=None, exclude_id=None):
    matches = []
    normalized_id = normalize_id_number(id_number)
    normalized_phone = normalize_phone(phone)
    for customer in Customer.query.all():
        if exclude_id and customer.id == int(exclude_id):
            continue
        reasons = []
        if normalized_id and normalize_id_number(customer.id_number) == normalized_id:
            reasons.append("ID number")
        if normalized_phone and normalize_phone(customer.phone) == normalized_phone:
            reasons.append("phone")
        if reasons:
            matches.append(
                {
                    "id": customer.id,
                    "display_name": customer.display_name,
                    "reasons": reasons,
                    "url": f"/customers/{customer.id}",
                }
            )
    return matches


def validate_customer_fields(
    *,
    title=None,
    name=None,
    id_number=None,
    address=None,
    phone=None,
    whatsapp=None,
    company_name=None,
    company_address=None,
    site_address=None,
    notes=None,
    whatsapp_same_as_phone=False,
    site_same_as_customer_address=False,
    exclude_id=None,
):
    errors = {}
    warnings = {}
    title = (title or "").strip() or None
    name = (name or "").strip() or None
    id_number = (id_number or "").strip() or None
    address = (address or "").strip() or None
    phone_raw = (phone or "").strip() or None
    whatsapp_raw = (whatsapp or "").strip() or None
    company_name = (company_name or "").strip() or None
    company_address = (company_address or "").strip() or None
    site_address = (site_address or "").strip() or None
    notes = (notes or "").strip() or None

    if title and title not in Customer.TITLES:
        errors["title"] = "Select a valid title."
    if not name and not company_name and not phone_raw:
        errors["name"] = "Enter a name, company name, or phone number."
        errors["company_name"] = "Enter a name, company name, or phone number."
        errors["phone"] = "Enter a name, company name, or phone number."
    if name and len(name) > 120:
        errors["name"] = "Name is too long."
    if company_name and len(company_name) > 160:
        errors["company_name"] = "Company name is too long."
    if id_number and len(id_number) > 60:
        errors["id_number"] = "ID number is too long."
    if phone_raw and len(phone_raw) > 40:
        errors["phone"] = "Phone is too long."
    if whatsapp_raw and len(whatsapp_raw) > 40:
        errors["whatsapp"] = "WhatsApp number is too long."

    phone = normalize_phone(phone_raw)
    whatsapp = normalize_phone(phone_raw) if whatsapp_same_as_phone and phone_raw else normalize_phone(whatsapp_raw)
    if site_same_as_customer_address and address:
        site_address = address

    if phone_raw:
        warning = phone_warning(phone)
        if warning:
            warnings["phone"] = warning
    if (whatsapp_raw or whatsapp_same_as_phone) and whatsapp:
        warning = phone_warning(whatsapp)
        if warning and not (whatsapp_same_as_phone and warnings.get("phone") == warning):
            warnings["whatsapp"] = warning

    duplicates = _duplicate_query(id_number=id_number, phone=phone, exclude_id=exclude_id)
    if duplicates:
        warnings["duplicate"] = duplicates

    if errors:
        raise CustomerValidationError(errors)

    return (
        {
            "title": title,
            "name": name,
            "id_number": id_number,
            "address": address,
            "phone": phone,
            "whatsapp": whatsapp,
            "company_name": company_name,
            "company_address": company_address,
            "site_address": site_address,
            "notes": notes,
        },
        warnings,
    )


def create_customer(**fields):
    data, warnings = validate_customer_fields(**fields)
    customer = Customer(**data)
    db.session.add(customer)
    db.session.commit()
    return customer, warnings


def update_customer(customer_id, **fields):
    data, warnings = validate_customer_fields(**fields, exclude_id=customer_id)
    customer = db.session.get(Customer, int(customer_id))
    if customer is None:
        raise ValueError("customer not found")
    for field, value in data.items():
        setattr(customer, field, value)
    db.session.commit()
    return customer, warnings


def search_customers(q):
    needle = (q or "").strip()
    customers = Customer.query.all()
    if not needle:
        return sorted(customers, key=lambda customer: (customer.display_name.casefold(), customer.id))
    needle_fold = needle.casefold()
    normalized = normalize_id_number(needle)
    normalized_phone = "".join(ch for ch in normalize_phone(needle) or needle if ch.isdigit() or ch == "+")
    matches = []
    for customer in customers:
        haystacks = [
            (customer.display_name or "").casefold(),
            (customer.name or "").casefold(),
            (customer.company_name or "").casefold(),
        ]
        if any(needle_fold in value for value in haystacks):
            matches.append(customer)
            continue
        if normalized and normalized in normalize_id_number(customer.id_number):
            matches.append(customer)
            continue
        phone_blob = "".join(ch for ch in (customer.phone or "") if ch.isdigit() or ch == "+")
        whatsapp_blob = "".join(ch for ch in (customer.whatsapp or "") if ch.isdigit() or ch == "+")
        if normalized_phone and (normalized_phone in phone_blob or normalized_phone in whatsapp_blob):
            matches.append(customer)
    return sorted(matches, key=lambda customer: (customer.display_name.casefold(), customer.id))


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
