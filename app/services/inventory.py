
from app.extensions import db
from app.models.item import Item
from app.models.stock_movement import StockMovement


class StockError(ValueError):
    pass


def apply_stock_movement(
    *,
    item_id: int,
    quantity_delta: int,
    reason: str,
    department: str,
    created_by_id: int,
    ref_type: str | None = None,
    ref_id: int | None = None,
    note: str | None = None,
) -> StockMovement:
    if quantity_delta == 0:
        raise StockError("quantity_delta cannot be zero")
    if department not in (StockMovement.DEPT_SALES, StockMovement.DEPT_RENTAL):
        raise StockError("invalid department")

    item = db.session.get(Item, item_id)
    if item is None:
        raise StockError("item not found")
    if not item.active:
        raise StockError("item is inactive")

    new_stock = (item.stock_on_hand or 0) + quantity_delta
    if new_stock < 0:
        raise StockError(f"insufficient stock for {item.name}")

    item.stock_on_hand = new_stock
    movement = StockMovement(
        item_id=item.id,
        quantity_delta=quantity_delta,
        reason=reason,
        department=department,
        ref_type=ref_type,
        ref_id=ref_id,
        note=note,
        created_by_id=created_by_id,
    )
    db.session.add(movement)
    return movement


def adjust_stock(*, item_id: int, quantity_delta: int, department: str, created_by_id: int, note: str = ""):
    movement = apply_stock_movement(
        item_id=item_id,
        quantity_delta=quantity_delta,
        reason=StockMovement.REASON_ADJUSTMENT,
        department=department,
        created_by_id=created_by_id,
        ref_type="manual_adjustment",
        note=note or None,
    )
    db.session.commit()
    return movement
