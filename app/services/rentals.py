from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental, RentalItem
from app.models.stock_movement import StockMovement
from app.services.inventory import apply_stock_movement
from app.services.rental_pricing import RateCard, calculate_rental_total, money


def _as_utc(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _rental_days(rented_out_at, due_at):
    delta = due_at - rented_out_at
    days = int(delta.total_seconds() // 86400)
    if delta.total_seconds() % 86400 != 0:
        days += 1
    return max(1, days)


def create_rental(*, customer_id, items, rented_out_at, due_at, created_by_id, note=None):
    """items: list of {item_id, quantity}. Creates Active rental and moves stock out."""
    if not items:
        raise ValueError("rental must have at least one item")
    customer = db.session.get(Customer, int(customer_id))
    if customer is None:
        raise ValueError("customer not found")

    rented_out_at = _as_utc(rented_out_at) or datetime.now(timezone.utc)
    due_at = _as_utc(due_at)
    if due_at is None or due_at <= rented_out_at:
        raise ValueError("due_at must be after rented_out_at")

    rental_days = _rental_days(rented_out_at, due_at)
    rental = Rental(
        customer_id=customer.id,
        department=StockMovement.DEPT_RENTAL,
        status=Rental.STATUS_ACTIVE,
        rented_out_at=rented_out_at,
        due_at=due_at,
        created_by_id=created_by_id,
        note=note or None,
    )
    db.session.add(rental)
    db.session.flush()

    subtotal = Decimal("0.00")
    deposit_total = Decimal("0.00")
    for line in items:
        item = db.session.get(Item, int(line["item_id"]))
        if item is None:
            raise ValueError("item not found")
        if not item.can_rent:
            raise ValueError(f"{item.name} is not available for rent")
        qty = int(line["quantity"])
        if qty <= 0:
            raise ValueError("quantity must be positive")

        rates = RateCard(item.rent_daily_rate, item.rent_weekly_rate, item.rent_monthly_rate)
        calc = calculate_rental_total(
            rental_days=rental_days,
            rates=rates,
            quantity=qty,
            late_days=0,
            damage_fee=Decimal("0.00"),
            deposit=money(Decimal(item.deposit_amount or 0) * qty),
        )
        line_subtotal = calc["rental_subtotal"]
        line_deposit = calc["deposit"]
        subtotal += line_subtotal
        deposit_total += line_deposit

        db.session.add(
            RentalItem(
                rental_id=rental.id,
                item_id=item.id,
                quantity=qty,
                daily_rate_snapshot=money(item.rent_daily_rate),
                weekly_rate_snapshot=money(item.rent_weekly_rate) if item.rent_weekly_rate is not None else None,
                monthly_rate_snapshot=money(item.rent_monthly_rate) if item.rent_monthly_rate is not None else None,
                deposit_snapshot=line_deposit,
                line_subtotal=line_subtotal,
            )
        )
        apply_stock_movement(
            item_id=item.id,
            quantity_delta=-qty,
            reason=StockMovement.REASON_RENT_OUT,
            department=StockMovement.DEPT_RENTAL,
            created_by_id=created_by_id,
            ref_type="rental",
            ref_id=rental.id,
        )

    rental.rental_subtotal = money(subtotal)
    rental.deposit_total = money(deposit_total)
    rental.late_fee = money(Decimal("0.00"))
    rental.damage_fee = money(Decimal("0.00"))
    # amount due on return (deposit held, not applied to subtotal until return)
    rental.total = money(subtotal)
    db.session.commit()
    return rental


def return_rental(*, rental_id, returned_at, created_by_id, damage_fee=Decimal("0.00"), note=None):
    rental = db.session.get(Rental, int(rental_id))
    if rental is None:
        raise ValueError("rental not found")
    if rental.status != Rental.STATUS_ACTIVE:
        raise ValueError("only active rentals can be returned")

    returned_at = _as_utc(returned_at) or datetime.now(timezone.utc)
    if returned_at < rental.rented_out_at:
        raise ValueError("returned_at cannot be before rented_out_at")

    due_at = _as_utc(rental.due_at)
    late_days = 0
    if returned_at > due_at:
        late_delta = returned_at - due_at
        late_days = int(late_delta.total_seconds() // 86400)
        if late_delta.total_seconds() % 86400 != 0:
            late_days += 1

    rental_days = _rental_days(_as_utc(rental.rented_out_at), min(returned_at, due_at) if returned_at <= due_at else due_at)
    # Recalculate based on agreed period for base, plus late days; deposit applied at settlement.
    subtotal = Decimal("0.00")
    late_fee = Decimal("0.00")
    for line in rental.items:
        rates = RateCard(line.daily_rate_snapshot, line.weekly_rate_snapshot, line.monthly_rate_snapshot)
        base = calculate_rental_total(
            rental_days=rental_days,
            rates=rates,
            quantity=line.quantity,
            late_days=late_days,
            damage_fee=Decimal("0.00"),
            deposit=Decimal("0.00"),
        )
        subtotal += base["rental_subtotal"]
        late_fee += base["late_fee"]
        apply_stock_movement(
            item_id=line.item_id,
            quantity_delta=line.quantity,
            reason=StockMovement.REASON_RENT_RETURN,
            department=StockMovement.DEPT_RENTAL,
            created_by_id=created_by_id,
            ref_type="rental",
            ref_id=rental.id,
        )

    damage_fee = money(damage_fee)
    gross = money(subtotal + late_fee + damage_fee)
    deposit_applied = min(money(rental.deposit_total), gross)
    total_due = money(gross - deposit_applied)

    rental.returned_at = returned_at
    rental.rental_subtotal = money(subtotal)
    rental.late_fee = money(late_fee)
    rental.damage_fee = damage_fee
    rental.total = total_due
    rental.status = Rental.STATUS_RETURNED
    if note:
        rental.note = ((rental.note + "\n") if rental.note else "") + note
    db.session.commit()
    return rental


def mark_rental_paid(*, rental_id, payment_method="cash", paid_at=None, created_by_id):
    rental = db.session.get(Rental, int(rental_id))
    if rental is None:
        raise ValueError("rental not found")
    if rental.status != Rental.STATUS_RETURNED:
        raise ValueError("only returned rentals can be marked paid")
    rental.status = Rental.STATUS_PAID
    rental.paid_at = _as_utc(paid_at) or datetime.now(timezone.utc)
    rental.payment_method = payment_method or "cash"
    rental.amount_paid = money(rental.total)
    db.session.commit()
    return rental
