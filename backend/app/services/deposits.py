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


def record_deposit(
    *,
    rental_id,
    amount,
    method="cash",
    paid_at=None,
    created_by_id,
    note=None,
    paid_by=None,
    reference=None,
    commit=True,
):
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
        paid_by=paid_by or None,
        reference=reference or None,
        note=note or None,
        created_by_id=created_by_id,
    )
    db.session.add(deposit)
    if commit:
        db.session.commit()
    else:
        db.session.flush()
    return deposit


def applied_amount(deposit_id):
    deposit = get_deposit(deposit_id)
    applied = ZERO
    for payment in Payment.query.filter_by(source_payment_id=deposit.id, kind=Payment.KIND_PAYMENT).all():
        if not payment.voided:
            applied = money(applied + money(payment.amount))
    return applied


def refunded_amount(deposit_id):
    deposit = get_deposit(deposit_id)
    refunded = ZERO
    for payment in Payment.query.filter_by(source_payment_id=deposit.id, kind=Payment.KIND_DEPOSIT_REFUND).all():
        if not payment.voided:
            refunded = money(refunded - money(payment.amount))
    return refunded


def remaining_amount(deposit_id):
    deposit = get_deposit(deposit_id)
    return money(money(deposit.amount) - applied_amount(deposit.id) - refunded_amount(deposit.id))


def apply_deposit(*, deposit_id, amount, applied_at=None, created_by_id, note=None):
    deposit = get_deposit(deposit_id)
    amount = money(amount)
    if amount <= ZERO:
        raise ValueError("applied amount must be positive")
    remaining = remaining_amount(deposit.id)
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
    remaining = remaining_amount(deposit.id)
    if remaining <= ZERO:
        raise ValueError("applied deposits cannot be refunded")
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("refund reason is required")

    refund = Payment(
        rental_id=deposit.rental_id,
        amount=-money(remaining),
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


def settle_deposits(*, rental_id, created_by_id, as_of=None):
    from app.services.rentals import get_rental_summary

    rental = db.session.get(Rental, int(rental_id))
    if rental is None:
        raise ValueError("rental not found")
    created = []
    deposits = [
        payment
        for payment in Payment.query.filter_by(
            rental_id=rental.id, kind=Payment.KIND_DEPOSIT_HELD
        ).order_by(Payment.id).all()
        if not payment.voided
    ]
    for deposit in deposits:
        remaining = remaining_amount(deposit.id)
        if remaining <= ZERO:
            continue
        summary = get_rental_summary(rental, as_of)
        apply_amount = money(min(remaining, max(ZERO, summary["balance"])))
        if apply_amount > ZERO:
            created.append(
                apply_deposit(
                    deposit_id=deposit.id,
                    amount=apply_amount,
                    applied_at=as_of,
                    created_by_id=created_by_id,
                    note="Deposit applied to final bill",
                )
            )
        summary = get_rental_summary(rental, as_of)
        if summary["items_out"] == 0 and remaining_amount(deposit.id) > ZERO:
            created.append(
                refund_deposit(
                    deposit_id=deposit.id,
                    reason="Excess deposit refunded on final settlement",
                    created_by_id=created_by_id,
                    refunded_at=as_of,
                )
            )
    return created
