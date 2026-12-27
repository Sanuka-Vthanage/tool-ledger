from app.extensions import db
from app.models.rental_sale_line import RentalSaleLine
from app.models.stock_movement import StockMovement
from app.services.inventory import apply_stock_movement
from app.services.rentals import (
    _audit,
    _require_owner,
    _sync_rental,
    add_rental_sale_line,
    sale_lines_total,
)

__all__ = ["add_rental_sale_line", "void_rental_sale_line", "sale_lines_total"]


def void_rental_sale_line(*, line_id, reason, created_by_id):
    _require_owner(created_by_id)
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("void reason is required")
    line = db.session.get(RentalSaleLine, int(line_id))
    if line is None:
        raise ValueError("sale line not found")
    if line.voided:
        raise ValueError("sale line is already voided")
    line.voided = True
    line.void_reason = reason
    apply_stock_movement(
        item_id=line.item_id,
        quantity_delta=line.qty,
        reason=StockMovement.REASON_SALE_VOID,
        department=StockMovement.DEPT_SALES,
        created_by_id=created_by_id,
        ref_type="rental_sale_line_void",
        ref_id=line.id,
        note=f"Void rental sale line: {reason}",
    )
    _sync_rental(line.rental)
    _audit(
        "void_rental_sale_line",
        "rental_sale_line",
        line.id,
        reason,
        created_by_id,
        details=f"rental={line.rental_id}, item={line.item_id}, qty={line.qty}",
    )
    db.session.commit()
    return line
