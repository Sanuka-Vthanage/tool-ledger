"""Turns models into JSON. Money is a string with two decimals; times are ISO 8601 in UTC."""

from decimal import Decimal

from app.models.rental_events import Payment
from app.services.deposits import remaining_amount
from app.services.invoices import as_utc
from app.services.rentals import get_rental_summary
from app.services.sales import get_sale_balance

ZERO = Decimal("0.00")


def money(value):
    return None if value is None else f"{Decimal(value):.2f}"


def when(value):
    return None if value is None else as_utc(value).isoformat().replace("+00:00", "Z")


def user(row):
    return {
        "id": row.id,
        "username": row.username,
        "full_name": row.full_name,
        "role": row.role,
        "active": row.active,
        "created_at": when(row.created_at),
    }


def _by(row):
    return row.created_by.full_name if row.created_by else None


def item(row):
    return {
        "id": row.public_id,
        "sku": row.sku,
        "name": row.name,
        "description": row.description,
        "sale_price": money(row.sale_price),
        "rent_daily_rate": money(row.rent_daily_rate),
        "rent_weekly_rate": money(row.rent_weekly_rate),
        "rent_monthly_rate": money(row.rent_monthly_rate),
        "deposit_amount": money(row.deposit_amount),
        "stock_on_hand": row.stock_on_hand,
        "low_stock_level": row.low_stock_level,
        "can_sell": row.can_sell,
        "can_rent": row.can_rent,
        "active": row.active,
        "created_at": when(row.created_at),
    }


def movement(row, refs):
    return {
        "id": row.id,
        "quantity_delta": row.quantity_delta,
        "reason": row.reason,
        "department": row.department,
        "ref_type": row.ref_type,
        "ref_id": refs.get((row.ref_type, row.ref_id)),
        "note": row.note,
        "created_by": _by(row),
        "created_at": when(row.created_at),
    }


def _sees_contacts(viewer):
    return viewer.role != "storekeeper"


def customer_ref(row, viewer):
    """The customer as shown on a sale, a rental or the overdue list."""
    if row is None:
        return None
    contacts = _sees_contacts(viewer)
    return {
        "id": row.public_id,
        # Without a name or company, the display name is the phone number.
        "display_name": row.display_name if contacts or row.name or row.company_name else f"Customer #{row.id}",
        "phone": row.phone if contacts else None,
        "whatsapp": row.whatsapp if contacts else None,
    }


def customer(row, viewer):
    contacts = _sees_contacts(viewer)

    def private(value):
        return value if contacts else None

    return {
        **customer_ref(row, viewer),
        "title": row.title,
        "name": row.name,
        "company_name": row.company_name,
        "id_number": private(row.id_number),
        "address": private(row.address),
        "company_address": private(row.company_address),
        "site_address": private(row.site_address),
        "notes": private(row.notes),
        "created_at": when(row.created_at),
    }


def payment(row):
    return {
        "id": row.id,
        "amount": money(row.amount),
        "method": row.method,
        "kind": row.kind,
        "department": row.department,
        "paid_at": when(row.paid_at),
        "paid_by": row.paid_by,
        "reference": row.reference,
        "note": row.note,
        "from_deposit": row.source_payment_id is not None,
        "voided": row.voided,
        "void_reason": row.void_reason,
        "created_by": _by(row),
    }


def sale_summary(row, viewer):
    balance = get_sale_balance(row)
    return {
        "id": row.public_id,
        "invoice_no": row.invoice_no,
        "customer": customer_ref(row.customer, viewer),
        "status": row.status,
        "payment_method": row.payment_method,
        "total": money(balance["total"]),
        "paid": money(balance["paid"]),
        "balance": money(balance["balance"]),
        "created_at": when(row.created_at),
    }


def sale(row, viewer):
    return {
        **sale_summary(row, viewer),
        "subtotal": money(row.subtotal),
        "discount": money(row.discount),
        "note": row.note,
        "created_by": _by(row),
        "customer_address": (row.customer.company_address or row.customer.address) if row.customer else None,
        "items": [
            {
                "id": line.id,
                "item_id": line.item.public_id,
                "sku": line.item.sku,
                "name": line.item.name,
                "quantity": line.quantity,
                "unit_price": money(line.unit_price),
                "line_total": money(line.line_total),
            }
            for line in row.items
        ],
        # A credit sale starts with a placeholder payment of zero, which is not a payment anyone made.
        "payments": [
            payment(entry)
            for entry in sorted(row.payments, key=lambda p: p.id, reverse=True)
            if entry.amount != ZERO
        ],
    }


def rental_totals(summary):
    return {
        key: money(summary[key])
        for key in (
            "billed",
            "rental_charges",
            "sale_charges",
            "damage_charges",
            "paid",
            "balance",
            "credit",
            "running_charge",
        )
    } | {key: summary[key] for key in ("items_out", "status", "overdue", "overdue_days")}


def rental_summary(row, viewer, summary=None):
    return {
        "id": row.public_id,
        "invoice_no": row.invoice_no,
        "customer": customer_ref(row.customer, viewer),
        "rented_out_at": when(row.rented_out_at),
        "due_at": when(row.due_at),
        "created_at": when(row.created_at),
        "totals": rental_totals(summary or get_rental_summary(row)),
    }


def rental(row, viewer):
    summary = get_rental_summary(row)
    return {
        **rental_summary(row, viewer, summary),
        "site_address": row.site_address,
        "taken_by": row.taken_by,
        "note": row.note,
        "suggested_deposit": money(row.deposit_total),
        "created_by": _by(row),
        "customer_address": row.customer.company_address or row.customer.address,
        "items": [
            {
                "id": line.id,
                "item_id": line.item.public_id,
                "sku": line.item.sku,
                "name": line.item.name,
                "quantity": line.quantity,
                "remaining": summary["remaining_by_line"][line.id],
                "daily_rate": money(line.daily_rate_snapshot),
                "weekly_rate": money(line.weekly_rate_snapshot),
                "monthly_rate": money(line.monthly_rate_snapshot),
                "sale_price": money(line.item.sale_price),
            }
            for line in row.items
        ],
        "sale_lines": [
            {
                "id": line.id,
                "item_id": line.item.public_id,
                "name": line.item.name,
                "sku": line.item.sku,
                "quantity": line.qty,
                "unit_price": money(line.unit_price),
                "line_total": money(line.line_total),
                "created_at": when(line.created_at),
                "created_by": _by(line),
                "voided": line.voided,
                "void_reason": line.void_reason,
            }
            for line in row.sale_lines
        ],
        "returns": [
            {
                "id": event.id,
                "returned_at": when(event.returned_at),
                "returned_by": event.returned_by,
                "note": event.note,
                "created_by": _by(event),
                "voided": event.voided,
                "void_reason": event.void_reason,
                "lines": [
                    {
                        "id": line.id,
                        "name": line.rental_item.item.name,
                        "quantity": line.qty,
                        "condition": line.condition,
                        "days_charged": line.days_charged,
                        "charge": money(line.charge),
                        "damage_charge": money(line.damage_charge),
                    }
                    for line in event.lines
                ],
            }
            for event in row.returns
        ],
        "payments": [payment(entry) for entry in row.payments],
        "deposits": [
            {
                **payment(entry),
                "remaining": money(ZERO if entry.voided else remaining_amount(entry.id)),
            }
            for entry in row.payments
            if entry.kind == Payment.KIND_DEPOSIT_HELD
        ],
    }


def backup_run(row):
    return {
        "id": row.id,
        "trigger": row.trigger,
        "status": row.status,
        "created_at": when(row.created_at),
        "finished_at": when(row.finished_at),
        "size_bytes": row.size_bytes,
        "error": row.error,
    }


def backup_status(status):
    """The link's token is left out on purpose."""
    link, last = status["link"], status["last_success"]
    return {
        **{key: status[key] for key in ("configured", "hour", "in_progress", "stalled", "overdue")},
        "link": link
        and {
            "account_email": link.account_email,
            "folder_url": f"https://drive.google.com/drive/folders/{link.folder_id}",
            "connected_at": when(link.connected_at),
            "needs_reconnect": link.needs_reconnect,
        },
        "last_success": last and backup_run(last),
        "recent": [backup_run(row) for row in status["recent"]],
    }
