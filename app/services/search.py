from app.models.rental import Rental
from app.models.sale import Sale
from app.services.customers import normalize_id_number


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
    if needle in (customer.name or "").casefold():
        return True
    normalized = normalize_id_number(needle)
    return bool(normalized) and normalized in normalize_id_number(customer.id_number)
