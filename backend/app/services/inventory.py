from decimal import Decimal
from difflib import SequenceMatcher

from app.extensions import db
from app.models.item import Item
from app.models.rental import Rental
from app.models.sale import Sale
from app.models.stock_movement import StockMovement


class StockError(ValueError):
    pass


def _next_sku():
    last = Item.query.order_by(Item.id.desc()).first()
    next_id = (last.id + 1) if last else 1
    return f"ITEM-{next_id:04d}"


def create_item(
    *,
    name,
    sku=None,
    description=None,
    sale_price=Decimal("0.00"),
    rent_daily_rate=Decimal("0.00"),
    rent_weekly_rate=None,
    rent_monthly_rate=None,
    deposit_amount=Decimal("0.00"),
    stock_on_hand=0,
    low_stock_level=None,
    can_sell=True,
    can_rent=True,
    created_by_id,
):
    name = (name or "").strip()
    sku = (sku or "").strip()
    if not name:
        raise ValueError("Name is required")
    if not sku:
        sku = _next_sku()
    existing_sku = Item.query.filter(Item.sku.ilike(sku)).first()
    if existing_sku:
        raise ValueError(f"SKU already exists: {existing_sku.sku}")
    warnings = []
    needle = " ".join("".join(ch if ch.isalnum() else " " for ch in name).lower().split())
    for existing in Item.query.filter(Item.active.is_(True)).all():
        existing_name = " ".join(
            "".join(ch if ch.isalnum() else " " for ch in (existing.name or "")).lower().split()
        )
        if not existing_name:
            continue
        if needle in existing_name or existing_name in needle:
            warnings.append(f"Similar item name exists: {existing.name} ({existing.sku})")
        elif SequenceMatcher(None, needle, existing_name).ratio() >= 0.75:
            warnings.append(f"Similar item name exists: {existing.name} ({existing.sku})")

    initial_stock = int(stock_on_hand or 0)
    if initial_stock < 0:
        raise ValueError("Opening stock cannot be negative")

    item = Item(
        sku=sku,
        name=name,
        description=(description or "").strip() or None,
        sale_price=Decimal(str(sale_price or "0")),
        rent_daily_rate=Decimal(str(rent_daily_rate or "0")),
        rent_weekly_rate=Decimal(str(rent_weekly_rate)) if rent_weekly_rate not in (None, "") else None,
        rent_monthly_rate=Decimal(str(rent_monthly_rate)) if rent_monthly_rate not in (None, "") else None,
        deposit_amount=Decimal(str(deposit_amount or "0")),
        stock_on_hand=0,
        low_stock_level=Item.DEFAULT_LOW_STOCK_LEVEL if low_stock_level is None else int(low_stock_level),
        can_sell=bool(can_sell),
        can_rent=bool(can_rent),
        active=True,
    )
    db.session.add(item)
    db.session.flush()
    if initial_stock > 0:
        apply_stock_movement(
            item_id=item.id,
            quantity_delta=initial_stock,
            reason=StockMovement.REASON_OPENING_STOCK,
            department=StockMovement.DEPT_SALES,
            created_by_id=created_by_id,
            ref_type="initial_stock",
            ref_id=item.id,
            note="Opening stock",
        )
    db.session.commit()
    return item, warnings


def update_item(item_id, **fields):
    """Update an item's details. Stock is changed only through stock movements."""
    item = db.session.get(Item, int(item_id))
    if item is None:
        raise ValueError("item not found")
    sku = (fields.get("sku") or "").strip()
    name = (fields.get("name") or "").strip()
    if not sku or not name:
        raise ValueError("SKU and name are required")
    clash = Item.query.filter(Item.sku.ilike(sku), Item.id != item.id).first()
    if clash:
        raise ValueError(f"SKU already exists: {clash.sku}")
    item.sku = sku
    item.name = name
    for field in (
        "description",
        "sale_price",
        "rent_daily_rate",
        "rent_weekly_rate",
        "rent_monthly_rate",
        "deposit_amount",
        "can_sell",
        "can_rent",
        "active",
    ):
        setattr(item, field, fields[field])
    if fields.get("low_stock_level") is not None:
        item.low_stock_level = int(fields["low_stock_level"])
    db.session.commit()
    return item


def list_movements(item_id, *, limit, offset=0):
    """An item's stock movements, newest first, with the total number of them."""
    query = StockMovement.query.filter_by(item_id=int(item_id))
    rows = query.order_by(StockMovement.id.desc()).offset(offset).limit(limit).all()
    return rows, query.count()


def movement_refs(rows):
    """The public id of the sale or rental behind each movement, keyed by (ref_type, ref_id)."""
    refs = {}
    for kind, model in (("sale", Sale), ("rental", Rental)):
        ids = {row.ref_id for row in rows if row.ref_type == kind and row.ref_id is not None}
        if ids:
            found = db.session.query(model.id, model.public_id).filter(model.id.in_(ids))
            refs.update({(kind, row_id): public_id for row_id, public_id in found})
    return refs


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
