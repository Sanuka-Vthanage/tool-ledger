from datetime import datetime, timezone
from decimal import Decimal
from math import ceil

from app.extensions import db
from app.models.audit import AuditLog
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental, RentalItem
from app.models.rental_events import Payment, RentalReturn, RentalReturnLine
from app.models.rental_sale_line import RentalSaleLine
from app.models.stock_movement import StockMovement
from app.models.user import User
from app.services.inventory import apply_stock_movement
from app.services.invoices import create_with_invoice
from app.services.rental_pricing import RateCard, choose_best_rental_charge, money
from app.services.deposits import record_deposit as _record_deposit

ZERO = money(Decimal("0.00"))


def as_utc(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


_as_utc = as_utc


def _ceil_days(start, end):
    if end <= start:
        return 0
    return int(ceil((end - start).total_seconds() / 86400))


def _overdue_days(due_at, now):
    return max(1, int((now - due_at).total_seconds() // 86400))


def _get_rental(rental):
    if isinstance(rental, Rental):
        return rental
    found = db.session.get(Rental, int(rental))
    if found is None:
        raise ValueError("rental not found")
    return found


def _rates_for(rental_item):
    return RateCard(
        rental_item.daily_rate_snapshot,
        rental_item.weekly_rate_snapshot,
        rental_item.monthly_rate_snapshot,
    )


def _unit_charge(days, rates):
    if days <= 0:
        return ZERO
    return money(choose_best_rental_charge(days, rates))


def _active_returns(rental):
    return [event for event in rental.returns if not event.voided]


def _returned_qty(rental_item):
    return sum(
        line.qty
        for event in _active_returns(rental_item.rental)
        for line in event.lines
        if line.rental_item_id == rental_item.id
    )


def _active_sale_lines(rental):
    return [line for line in rental.sale_lines if not line.voided]


def sale_lines_total(rental):
    return money(sum((money(line.line_total) for line in _active_sale_lines(rental)), ZERO))


def get_rental_summary(rental, as_of=None):
    rental = _get_rental(rental)
    now = as_utc(as_of) or datetime.now(timezone.utc)
    rented_out_at = as_utc(rental.rented_out_at)

    rental_charges = ZERO
    damage_charges = ZERO
    paid = ZERO
    items_out = 0
    running_charge = ZERO
    any_returned = False
    remaining_by_line = {}

    for line in rental.items:
        returned = _returned_qty(line)
        remaining = max(0, line.quantity - returned)
        remaining_by_line[line.id] = remaining
        items_out += remaining

        # Tools still out are charged from the day they went out, whatever came back before them.
        if remaining > 0:
            days = _ceil_days(rented_out_at, now)
            running_charge += money(_unit_charge(days, _rates_for(line)) * remaining)

    for event in _active_returns(rental):
        any_returned = True
        for line in event.lines:
            rental_charges += money(line.charge)
            damage_charges += money(line.damage_charge)

    for payment in rental.payments:
        if not payment.voided and payment.kind in Payment.BILL_KINDS:
            paid += money(payment.amount)

    rental_charges = money(rental_charges)
    damage_charges = money(damage_charges)
    sale_charges = sale_lines_total(rental)
    billed = money(rental_charges + damage_charges + sale_charges)
    paid = money(paid)
    balance = money(billed - paid)
    credit = money(max(ZERO, -balance))

    if items_out == 0 and balance <= ZERO:
        status = Rental.STATUS_PAID
    elif items_out == 0:
        status = Rental.STATUS_RETURNED_UNPAID
    elif any_returned:
        status = Rental.STATUS_PARTIALLY_RETURNED
    else:
        status = Rental.STATUS_ACTIVE

    due_at = as_utc(rental.due_at)
    overdue = due_at is not None and due_at < now and items_out > 0
    overdue_days = _overdue_days(due_at, now) if overdue else 0

    return {
        "billed": billed,
        "rental_charges": rental_charges,
        "sale_charges": sale_charges,
        "damage_charges": damage_charges,
        "paid": paid,
        "balance": balance,
        "credit": credit,
        "items_out": items_out,
        "running_charge": money(running_charge),
        "status": status,
        "overdue": overdue,
        "overdue_days": overdue_days,
        "remaining_by_line": remaining_by_line,
    }


def get_overdue_rentals(now=None):
    now = as_utc(now) or datetime.now(timezone.utc)
    overdue = []
    for rental in Rental.query.filter(Rental.due_at.isnot(None)).all():
        summary = get_rental_summary(rental, now)
        if not summary["overdue"]:
            continue
        overdue.append(
            {
                "rental": rental,
                "customer": rental.customer,
                "summary": summary,
                "due_at": rental.due_at,
                "days_overdue": summary["overdue_days"],
                "items_out": summary["items_out"],
            }
        )
    overdue.sort(key=lambda entry: entry["days_overdue"], reverse=True)
    return overdue


def _sync_rental(rental, as_of=None):
    summary = get_rental_summary(rental, as_of)
    active_returns = _active_returns(rental)
    active_payments = [
        payment
        for payment in rental.payments
        if not payment.voided and payment.kind == Payment.KIND_PAYMENT
    ]

    rental.status = summary["status"]
    rental.rental_subtotal = summary["rental_charges"]
    rental.damage_fee = summary["damage_charges"]
    rental.late_fee = ZERO
    rental.total = summary["billed"]
    rental.amount_paid = summary["paid"]
    returned_times = [as_utc(event.returned_at) for event in active_returns]
    rental.returned_at = max(returned_times, default=None)
    if summary["items_out"] > 0:
        rental.returned_at = None
    paid_times = [as_utc(payment.paid_at) for payment in active_payments]
    rental.paid_at = max(paid_times, default=None)
    rental.payment_method = active_payments[-1].method if active_payments else None
    return summary


def _add_sale_line_in_tx(rental, *, item_id, qty, created_by_id, unit_price=None):
    item = db.session.get(Item, int(item_id))
    if item is None:
        raise ValueError("item not found")
    if not item.can_sell:
        raise ValueError(f"{item.name} is not for sale")
    qty = int(qty)
    if qty <= 0:
        raise ValueError("quantity must be positive")
    price = money(item.sale_price if unit_price is None else unit_price)
    if price < ZERO:
        raise ValueError("unit price cannot be negative")
    line = RentalSaleLine(
        rental_id=rental.id,
        item_id=item.id,
        qty=qty,
        unit_price=price,
        line_total=money(price * qty),
        created_by_id=created_by_id,
    )
    db.session.add(line)
    db.session.flush()
    apply_stock_movement(
        item_id=item.id,
        quantity_delta=-qty,
        reason=StockMovement.REASON_SALE,
        department=StockMovement.DEPT_SALES,
        created_by_id=created_by_id,
        ref_type="rental_sale_line",
        ref_id=line.id,
        note=f"Rental #{rental.id} sale line",
    )
    return line


def add_rental_sale_line(*, rental_id, item_id, qty, created_by_id, unit_price=None):
    rental = _get_rental(rental_id)
    if rental.status == Rental.STATUS_PAID:
        raise ValueError("cannot add sale items to a paid rental")
    try:
        line = _add_sale_line_in_tx(
            rental,
            item_id=item_id,
            qty=qty,
            created_by_id=created_by_id,
            unit_price=unit_price,
        )
        _sync_rental(rental)
        db.session.commit()
        return line
    except Exception:
        db.session.rollback()
        raise


def create_rental(
    *,
    customer_id,
    items,
    rented_out_at,
    due_at,
    created_by_id,
    note=None,
    site_address=None,
    deposit_amount=None,
    deposit_method="cash",
    deposit_reference=None,
    sale_lines=None,
    taken_by=None,
):
    """Create an Active rental with a server-generated invoice number."""

    def build(invoice_no):
        return _create_rental_with_invoice(
            invoice_no,
            customer_id=customer_id,
            items=items,
            rented_out_at=rented_out_at,
            due_at=due_at,
            created_by_id=created_by_id,
            note=note,
            site_address=site_address,
            deposit_amount=deposit_amount,
            deposit_method=deposit_method,
            deposit_reference=deposit_reference,
            sale_lines=sale_lines,
            taken_by=taken_by,
        )

    return create_with_invoice(build, "R")


def _create_rental_with_invoice(
    invoice_no,
    *,
    customer_id,
    items,
    rented_out_at,
    due_at,
    created_by_id,
    note=None,
    site_address=None,
    deposit_amount=None,
    deposit_method="cash",
    deposit_reference=None,
    sale_lines=None,
    taken_by=None,
):
    """Create an Active rental. Bill totals are derived later from return/payment events."""
    if not items:
        raise ValueError("rental must have at least one item")

    customer = db.session.get(Customer, int(customer_id))
    if customer is None:
        raise ValueError("customer not found")

    rented_out_at = as_utc(rented_out_at) or datetime.now(timezone.utc)
    due_at = as_utc(due_at)
    if due_at is not None and due_at <= rented_out_at:
        raise ValueError("due_at must be after rented_out_at")

    rental = Rental(
        invoice_no=invoice_no,
        customer_id=customer.id,
        department=StockMovement.DEPT_RENTAL,
        status=Rental.STATUS_ACTIVE,
        rented_out_at=rented_out_at,
        due_at=due_at,
        created_by_id=created_by_id,
        note=note or None,
        site_address=(site_address or "").strip() or None,
        taken_by=taken_by or None,
        rental_subtotal=ZERO,
        damage_fee=ZERO,
        late_fee=ZERO,
        total=ZERO,
        amount_paid=ZERO,
    )
    db.session.add(rental)
    db.session.flush()

    deposit_total = ZERO
    for line in items:
        item = db.session.get(Item, int(line["item_id"]))
        if item is None:
            raise ValueError("item not found")
        if not item.can_rent:
            raise ValueError(f"{item.name} is not available for rent")
        qty = int(line["quantity"])
        if qty <= 0:
            raise ValueError("quantity must be positive")

        deposit_total += money(money(item.deposit_amount or ZERO) * qty)
        db.session.add(
            RentalItem(
                rental_id=rental.id,
                item_id=item.id,
                quantity=qty,
                daily_rate_snapshot=money(item.rent_daily_rate),
                weekly_rate_snapshot=money(item.rent_weekly_rate) if item.rent_weekly_rate is not None else None,
                monthly_rate_snapshot=money(item.rent_monthly_rate) if item.rent_monthly_rate is not None else None,
                deposit_snapshot=money(item.deposit_amount or ZERO),
                line_subtotal=ZERO,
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

    rental.deposit_total = money(deposit_total)
    db.session.flush()

    for line in sale_lines or []:
        _add_sale_line_in_tx(
            rental,
            item_id=line["item_id"],
            qty=line["quantity"],
            created_by_id=created_by_id,
            unit_price=line.get("unit_price"),
        )

    if deposit_amount is not None and money(deposit_amount) > ZERO:
        _record_deposit(
            rental_id=rental.id,
            amount=deposit_amount,
            method=deposit_method or "cash",
            paid_at=rental.rented_out_at,
            created_by_id=created_by_id,
            note="Deposit received on rental creation",
            paid_by=taken_by,
            reference=deposit_reference,
            commit=False,
        )

    _sync_rental(rental)
    db.session.commit()
    return rental


def _record_return(rental, lines, returned_at, *, created_by_id, note=None, returned_by=None, commit=True):
    """Record a partial/full return. Charges are computed from snapshots and prior events."""
    rental = _get_rental(rental)
    returned_at = as_utc(returned_at) or datetime.now(timezone.utc)
    rented_out_at = as_utc(rental.rented_out_at)
    if returned_at < rented_out_at:
        raise ValueError("returned_at cannot be before rented_out_at")

    active_returns = _active_returns(rental)
    if any(as_utc(event.returned_at) > returned_at for event in active_returns):
        raise ValueError("returned_at cannot be before a previous return")
    if not lines:
        raise ValueError("at least one return line is required")

    prepared = []
    planned = {}
    for raw in lines:
        rental_item = db.session.get(RentalItem, int(raw["rental_item_id"]))
        if rental_item is None or rental_item.rental_id != rental.id:
            raise ValueError("rental item not found")

        qty = int(raw["qty"])
        if qty <= 0:
            raise ValueError("return quantity must be positive")
        remaining = rental_item.quantity - _returned_qty(rental_item) - planned.get(rental_item.id, 0)
        if qty > remaining:
            raise ValueError(f"cannot return {qty}; only {remaining} still out")
        planned[rental_item.id] = planned.get(rental_item.id, 0) + qty

        condition = raw.get("condition") or RentalReturn.CONDITION_OK
        if condition not in (
            RentalReturn.CONDITION_OK,
            RentalReturn.CONDITION_DAMAGED,
            RentalReturn.CONDITION_LOST,
        ):
            raise ValueError("condition must be ok, damaged, or lost")

        # Every tool is charged for its full time out, whatever came back before it.
        days_charged = _ceil_days(rented_out_at, returned_at)
        if days_charged <= 0:
            raise ValueError("returned_at must be after rented_out_at")
        charge = money(_unit_charge(days_charged, _rates_for(rental_item)) * qty)

        item = db.session.get(Item, rental_item.item_id)
        default_damage = ZERO
        if condition == RentalReturn.CONDITION_LOST:
            default_damage = money(money(item.sale_price or ZERO) * qty)
        damage_value = raw.get("damage_charge")
        damage_charge = money(damage_value) if damage_value is not None else default_damage
        if damage_charge < ZERO:
            raise ValueError("damage_charge cannot be negative")

        prepared.append(
            {
                "rental_item": rental_item,
                "qty": qty,
                "condition": condition,
                "days_charged": days_charged,
                "charge": charge,
                "damage_charge": damage_charge,
            }
        )

    event = RentalReturn(
        rental=rental,
        returned_at=returned_at,
        returned_by=returned_by or None,
        note=note or None,
        created_by_id=created_by_id,
    )
    db.session.add(event)
    db.session.flush()

    movements = []
    for prepared_line in prepared:
        rental_item = prepared_line["rental_item"]
        qty = prepared_line["qty"]
        condition = prepared_line["condition"]
        event.lines.append(
            RentalReturnLine(
                return_id=event.id,
                rental_item_id=rental_item.id,
                qty=qty,
                condition=condition,
                days_charged=prepared_line["days_charged"],
                charge=prepared_line["charge"],
                damage_charge=prepared_line["damage_charge"],
            )
        )

        if condition == RentalReturn.CONDITION_OK:
            movements.append((rental_item.item_id, qty, StockMovement.REASON_RENT_RETURN, "Returned to stock"))
        else:
            movements.append((rental_item.item_id, 0, StockMovement.REASON_DAMAGE, f"{condition}, not restocked"))

    db.session.flush()

    for item_id, qty_delta, reason, note_text in movements:
        if qty_delta > 0:
            apply_stock_movement(
                item_id=item_id,
                quantity_delta=qty_delta,
                reason=reason,
                department=StockMovement.DEPT_RENTAL,
                created_by_id=created_by_id,
                ref_type="rental_return",
                ref_id=event.id,
                note=note_text,
            )
        else:
            db.session.add(
                StockMovement(
                    item_id=item_id,
                    quantity_delta=0,
                    reason=reason,
                    department=StockMovement.DEPT_RENTAL,
                    ref_type="rental_return",
                    ref_id=event.id,
                    note=note_text,
                    created_by_id=created_by_id,
                )
            )

    _sync_rental(rental, returned_at)
    if commit:
        db.session.commit()
        from app.services.deposits import settle_deposits

        settle_deposits(rental_id=rental.id, created_by_id=created_by_id, as_of=returned_at)
    return event


def _sales_paid(rental):
    """What has been paid towards goods sold on the rental, less what was given back for them."""
    return money(
        sum(
            (
                money(payment.amount)
                for payment in rental.payments
                if not payment.voided
                and payment.kind in Payment.BILL_KINDS
                and payment.department == StockMovement.DEPT_SALES
            ),
            ZERO,
        )
    )


def _record_payment(
    rental,
    amount,
    method="cash",
    *,
    created_by_id,
    paid_at=None,
    note=None,
    sale_id=None,
    paid_by=None,
    reference=None,
    commit=True,
):
    rental = _get_rental(rental)
    amount = money(amount)
    if amount <= ZERO:
        raise ValueError("payment amount must be positive")

    summary = get_rental_summary(rental)
    # While tools are out more rent is still to come, so extra money is kept as credit for it.
    if summary["items_out"] == 0 and amount > summary["balance"]:
        raise ValueError(f"payment exceeds balance of {summary['balance']}")

    paid_at = as_utc(paid_at) or datetime.now(timezone.utc)
    sales_outstanding = money(max(ZERO, summary["sale_charges"] - _sales_paid(rental)))
    sales_alloc = money(min(amount, sales_outstanding))
    rental_alloc = money(amount - sales_alloc)

    allocations = []
    if sales_alloc > ZERO:
        allocations.append((StockMovement.DEPT_SALES, sales_alloc))
    if rental_alloc > ZERO:
        allocations.append((StockMovement.DEPT_RENTAL, rental_alloc))
    if not allocations:
        allocations.append((StockMovement.DEPT_SALES if sale_id else StockMovement.DEPT_RENTAL, amount))

    payments = []
    for department, part in allocations:
        payments.append(
            Payment(
                rental=rental,
                sale_id=sale_id if department == StockMovement.DEPT_SALES else None,
                amount=part,
                method=method or "cash",
                department=department,
                kind=Payment.KIND_PAYMENT,
                paid_at=paid_at,
                paid_by=paid_by or None,
                reference=reference or None,
                note=note or None,
                created_by_id=created_by_id,
            )
        )
    _save_group(payments)
    _sync_rental(rental, paid_at)
    if commit:
        db.session.commit()
    return payments[0]


def _save_group(payments):
    """Saves the parts of one payment so that they are voided together."""
    for payment in payments:
        db.session.add(payment)
    db.session.flush()
    group_id = payments[0].id
    for payment in payments:
        payment.allocation_group_id = group_id
    db.session.flush()


def refund_credit(*, rental_id, method="cash", created_by_id, paid_by=None, reference=None, note=None):
    """Record that the credit left on a finished rental was handed back to the customer."""
    # Lock the rental so that two clicks cannot give the same credit back twice.
    rental = db.session.get(Rental, int(rental_id), with_for_update=True, populate_existing=True)
    if rental is None:
        raise ValueError("rental not found")
    summary = get_rental_summary(rental)
    if summary["items_out"] > 0:
        raise ValueError("credit can be given back once every tool is returned")
    credit = summary["credit"]
    if credit <= ZERO:
        raise ValueError("there is no credit to give back")

    sales_over = max(ZERO, _sales_paid(rental) - summary["sale_charges"])
    sales_part = money(min(credit, sales_over))
    now = datetime.now(timezone.utc)
    refunds = [
        Payment(
            rental=rental,
            amount=-part,
            method=method or "cash",
            department=department,
            kind=Payment.KIND_REFUND,
            paid_at=now,
            paid_by=paid_by or None,
            reference=reference or None,
            note=note or None,
            created_by_id=created_by_id,
        )
        for department, part in (
            (StockMovement.DEPT_SALES, sales_part),
            (StockMovement.DEPT_RENTAL, money(credit - sales_part)),
        )
        if part > ZERO
    ]
    _save_group(refunds)
    _sync_rental(rental)
    db.session.commit()
    return refunds[0]


def record_return(rental, lines, returned_at, *, created_by_id, note=None, returned_by=None):
    return _record_return(
        rental, lines, returned_at, created_by_id=created_by_id, note=note, returned_by=returned_by
    )


def record_payment(
    rental,
    amount,
    method="cash",
    *,
    created_by_id,
    paid_at=None,
    note=None,
    sale_id=None,
    paid_by=None,
    reference=None,
):
    return _record_payment(
        rental,
        amount,
        method,
        created_by_id=created_by_id,
        paid_at=paid_at,
        note=note,
        sale_id=sale_id,
        paid_by=paid_by,
        reference=reference,
    )


def record_activity(
    rental,
    lines,
    returned_at,
    *,
    amount=None,
    method="cash",
    created_by_id,
    return_note=None,
    payment_note=None,
    paid_at=None,
    sale_id=None,
    person=None,
    reference=None,
):
    """One visit: tools back, money, or both. `person` is who came, and is kept on both."""
    rental = _get_rental(rental)
    if amount is not None:
        amount = money(amount)
        if amount < ZERO:
            raise ValueError("payment amount cannot be negative")
    if not lines and (amount is None or amount <= ZERO):
        raise ValueError("nothing to record")

    try:
        return_event = None
        if lines:
            return_event = _record_return(
                rental,
                lines,
                returned_at,
                created_by_id=created_by_id,
                note=return_note,
                returned_by=person,
                commit=False,
            )

        if amount is None:
            amount = money(max(ZERO, get_rental_summary(rental)["balance"]))

        payment = None
        if amount > ZERO:
            payment = _record_payment(
                rental,
                amount,
                method,
                created_by_id=created_by_id,
                paid_at=paid_at,
                note=payment_note,
                sale_id=sale_id,
                paid_by=person,
                reference=reference,
                commit=False,
            )

        db.session.commit()
        from app.services.deposits import settle_deposits

        settle_deposits(rental_id=rental.id, created_by_id=created_by_id)
        return {"return": return_event, "payment": payment}
    except Exception:
        db.session.rollback()
        raise


def _require_owner(created_by_id):
    user = db.session.get(User, int(created_by_id))
    if user is None or user.role != User.ROLE_OWNER:
        raise PermissionError("only the owner can void events")


def _audit(action, entity_type, entity_id, reason, created_by_id, details=None):
    db.session.add(
        AuditLog(
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            reason=reason,
            details=details,
            created_by_id=created_by_id,
        )
    )


def void_return(return_id, *, reason, created_by_id):
    _require_owner(created_by_id)
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("void reason is required")

    event = db.session.get(RentalReturn, int(return_id))
    if event is None:
        raise ValueError("return not found")
    if event.voided:
        raise ValueError("return is already voided")

    event.voided = True
    event.void_reason = reason

    for line in event.lines:
        if line.condition == RentalReturn.CONDITION_OK:
            apply_stock_movement(
                item_id=line.rental_item.item_id,
                quantity_delta=-line.qty,
                reason=StockMovement.REASON_RENT_RETURN_VOID,
                department=StockMovement.DEPT_RENTAL,
                created_by_id=created_by_id,
                ref_type="rental_return_void",
                ref_id=event.id,
                note=f"Void return: {reason}",
            )
        else:
            db.session.add(
                StockMovement(
                    item_id=line.rental_item.item_id,
                    quantity_delta=0,
                    reason=StockMovement.REASON_DAMAGE_VOID,
                    department=StockMovement.DEPT_RENTAL,
                    ref_type="rental_return_void",
                    ref_id=event.id,
                    note=f"Void {line.condition} return: {reason}",
                    created_by_id=created_by_id,
                )
            )

    _audit(
        "void_return",
        "rental_return",
        event.id,
        reason,
        created_by_id,
        details=f"rental={event.rental_id}, returned_at={event.returned_at}",
    )
    _sync_rental(event.rental)
    db.session.commit()
    return event


def void_payment(payment_id, *, reason, created_by_id):
    _require_owner(created_by_id)
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("void reason is required")

    payment = db.session.get(Payment, int(payment_id))
    if payment is None:
        raise ValueError("payment not found")
    if payment.voided:
        raise ValueError("payment is already voided")

    group_id = payment.allocation_group_id or payment.id
    rows = [
        row
        for row in Payment.query.filter_by(allocation_group_id=group_id).all()
    ]
    if payment not in rows:
        rows.append(payment)
    total = ZERO
    for row in rows:
        row.voided = True
        row.void_reason = reason
        total = money(total + money(row.amount))
    _audit(
        "void_payment",
        "payment",
        group_id,
        reason,
        created_by_id,
        details=f"rental={payment.rental_id}, sale={payment.sale_id}, amount={total}",
    )
    if payment.rental_id:
        _sync_rental(payment.rental)
    db.session.commit()
    return payment









