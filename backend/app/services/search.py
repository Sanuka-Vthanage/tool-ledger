from app.models.rental import Rental
from app.models.sale import Sale
from app.services.customers import normalize_id_number, normalize_phone


def _digits(value):
    return "".join(ch for ch in (value or "") if ch.isdigit() or ch == "+")


def search_sales(q, *, limit=200):
    query = Sale.query.order_by(Sale.created_at.desc())
    if not (q or "").strip():
        return query.limit(limit).all()
    matches = [
        sale
        for sale in query.all()
        if _matches(q, invoice_no=sale.invoice_no, customer=sale.customer)
    ]
    return matches[:limit]


def search_rentals(q, *, limit=200):
    query = Rental.query.order_by(Rental.created_at.desc())
    if not (q or "").strip():
        return query.limit(limit).all()
    matches = [
        rental
        for rental in query.all()
        if _matches(q, invoice_no=rental.invoice_no, customer=rental.customer)
    ]
    return matches[:limit]


def _matches(q, *, invoice_no, customer):
    needle = (q or "").strip().casefold()
    if not needle:
        return True
    if needle in (invoice_no or "").casefold():
        return True
    if customer is None:
        return False
    haystacks = [
        (customer.display_name or "").casefold(),
        (customer.name or "").casefold(),
        (customer.company_name or "").casefold(),
        (customer.address or "").casefold(),
        (customer.company_address or "").casefold(),
        (customer.site_address or "").casefold(),
        (customer.whatsapp or "").casefold(),
    ]
    if any(needle in value for value in haystacks):
        return True
    normalized = normalize_id_number(needle)
    if normalized and normalized in normalize_id_number(customer.id_number):
        return True
    normalized_phone = _digits(normalize_phone(needle))
    return bool(normalized_phone) and (
        normalized_phone in _digits(customer.phone) or normalized_phone in _digits(customer.whatsapp)
    )
