from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental_events import Payment
from app.models.sale import Sale, SaleItem
from app.models.stock_movement import StockMovement
from app.services.inventory import apply_stock_movement
from app.services.invoices import create_with_invoice


def _money(value):
    return Decimal(str(value)).quantize(Decimal("0.01"))


def create_sale(
    *, customer_id, items, payment_method, created_by_id, note=None, discount=Decimal("0.00"), reference=None
):
    """Create a completed sale, its payment row, and stock movements."""

    def build(invoice_no):
        if not items:
            raise ValueError("sale must have at least one item")

        customer = None
        if customer_id:
            customer = db.session.get(Customer, int(customer_id))
            if customer is None:
                raise ValueError("customer not found")

        method = payment_method or "cash"
        paid_at = datetime.now(timezone.utc)
        sale = Sale(
            invoice_no=invoice_no,
            customer_id=customer.id if customer else None,
            department=StockMovement.DEPT_SALES,
            status=Sale.STATUS_COMPLETED,
            payment_method=method,
            paid_at=paid_at,
            created_by_id=created_by_id,
            note=note or None,
            discount=_money(discount),
        )
        db.session.add(sale)
        db.session.flush()

        subtotal = Decimal("0.00")
        for line in items:
            item = db.session.get(Item, int(line["item_id"]))
            if item is None:
                raise ValueError("item not found")
            if not item.can_sell:
                raise ValueError(f"{item.name} is not for sale")
            qty = int(line["quantity"])
            if qty <= 0:
                raise ValueError("quantity must be positive")
            unit_price = _money(item.sale_price)
            line_total = _money(unit_price * qty)
            subtotal += line_total
            db.session.add(
                SaleItem(
                    sale_id=sale.id,
                    item_id=item.id,
                    quantity=qty,
                    unit_price=unit_price,
                    line_total=line_total,
                )
            )
            apply_stock_movement(
                item_id=item.id,
                quantity_delta=-qty,
                reason=StockMovement.REASON_SALE,
                department=StockMovement.DEPT_SALES,
                created_by_id=created_by_id,
                ref_type="sale",
                ref_id=sale.id,
            )

        sale.subtotal = _money(subtotal)
        sale.total = _money(max(Decimal("0.00"), sale.subtotal - _money(discount)))

        immediate = method.lower() != "credit"
        db.session.add(
            Payment(
                sale_id=sale.id,
                amount=sale.total if immediate else Decimal("0.00"),
                method=method,
                department=StockMovement.DEPT_SALES,
                kind=Payment.KIND_PAYMENT,
                paid_at=paid_at,
                reference=(reference or None) if immediate else None,
                note="Sale payment" if immediate else "Credit sale",
                created_by_id=created_by_id,
            )
        )
        db.session.commit()
        return sale

    return create_with_invoice(build, "S")


def get_sale_balance(sale):
    total = _money(sale.total)
    paid = Decimal("0.00")
    for payment in sale.payments:
        if not payment.voided:
            paid += _money(payment.amount)
    paid = _money(paid)
    balance = _money(total - paid)
    credit = _money(max(Decimal("0.00"), -balance))
    return {"total": total, "paid": paid, "balance": balance, "credit": credit}


def record_sale_payment(
    *, sale_id, amount, method, created_by_id, paid_at=None, note=None, paid_by=None, reference=None
):
    """Record money received against a sale that still has a balance."""
    # Lock the sale so two payments taken at the same moment cannot both pass the balance check.
    sale = db.session.get(Sale, int(sale_id), with_for_update=True)
    if sale is None:
        raise ValueError("sale not found")
    if sale.status == Sale.STATUS_CANCELLED:
        raise ValueError("cannot take payment for a cancelled sale")
    amount = _money(amount)
    if amount <= Decimal("0.00"):
        raise ValueError("payment amount must be positive")
    balance = get_sale_balance(sale)["balance"]
    if amount > balance:
        raise ValueError(f"payment exceeds balance of {balance}")

    payment = Payment(
        sale=sale,
        amount=amount,
        method=method,
        department=StockMovement.DEPT_SALES,
        kind=Payment.KIND_PAYMENT,
        paid_at=paid_at or datetime.now(timezone.utc),
        paid_by=paid_by or None,
        reference=reference or None,
        note=note or None,
        created_by_id=created_by_id,
    )
    db.session.add(payment)
    db.session.commit()
    return payment


def is_unpaid_credit_sale(sale, balance=None):
    if sale.status == Sale.STATUS_CANCELLED:
        return False
    if (sale.payment_method or "").lower() != "credit":
        return False
    summary = balance if balance is not None else get_sale_balance(sale)
    return summary["balance"] > Decimal("0.00")
