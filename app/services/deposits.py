from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db
from app.models.rental import Rental
from app.models.rental_events import Payment
from app.services.invoices import as_utc
from app.services.rental_pricing import money

ZERO = money(Decimal("0.00"))


def get_deposit(deposit_id):
    deposit = db.session.get(Payment, int(deposit_id))
    if deposit is None or deposit.kind != Payment.KIND_DEPOSIT_HELD:
        raise ValueError("deposit not found")
    return deposit


def record_deposit(*, rental_id, amount, method="cash", paid_at=None, created_by_id, note=None):
    rental = db.session.get(Rental, int(rental_id))
    if rental is None:
        raise ValueError("rental not found")
    amount = money(amount)
    if amount <= ZERO:
        raise ValueError("deposit amount must be positive")

    deposit = Payment(
        rental_id=rental.id,
        amount=amount,
        method=method or "cash",
        department="rental",
        kind=Payment.KIND_DEPOSIT_HELD,
        paid_at=as_utc(paid_at) or datetime.now(timezone.utc),
        note=note or None,
        created_by_id=created_by_id,
    )
    db.session.add(deposit)
    db.session.commit()
    return deposit


def applied_amount(deposit_id):
    deposit = get_deposit(deposit_id)
    applied = ZERO
    for payment in Payment.query.filter_by(source_payment_id=deposit.id, kind=Payment.KIND_PAYMENT).all():
        if not payment.voided:
            applied = money(applied + money(payment.amount))
    return applied


def apply_deposit(*, deposit_id, amount, applied_at=None, created_by_id, note=None):
    deposit = get_deposit(deposit_id)
    amount = money(amount)
    if amount <= ZERO:
        raise ValueError("applied amount must be positive")
    remaining = money(money(deposit.amount) - applied_amount(deposit.id))
    if amount > remaining:
        raise ValueError(f"applied amount exceeds remaining deposit of {remaining}")

    payment = Payment(
        rental_id=deposit.rental_id,
        amount=amount,
        method=deposit.method,
        department="rental",
        kind=Payment.KIND_PAYMENT,
        paid_at=as_utc(applied_at) or deposit.paid_at,
        note=note or "Deposit applied to bill",
        created_by_id=created_by_id,
        source_payment_id=deposit.id,
    )
    db.session.add(payment)
    db.session.commit()
    return payment


def refund_deposit(*, deposit_id, reason, created_by_id, refunded_at=None):
    deposit = get_deposit(deposit_id)
    remaining = applied_amount(deposit.id)
    if remaining > ZERO:
        raise ValueError("applied deposits cannot be refunded")
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("refund reason is required")

    refund = Payment(
        rental_id=deposit.rental_id,
        amount=-money(deposit.amount),
        method=deposit.method,
        department="rental",
        kind=Payment.KIND_DEPOSIT_REFUND,
        paid_at=as_utc(refunded_at) or datetime.now(timezone.utc),
        note=f"Deposit refunded: {reason}",
        created_by_id=created_by_id,
        source_payment_id=deposit.id,
    )
    db.session.add(refund)
    db.session.commit()
    return refund
