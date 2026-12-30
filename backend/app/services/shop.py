from flask import current_app

from app.extensions import db
from app.models.audit import AuditLog
from app.models.shop import ShopDetails

ONLY_ROW = 1


def get_shop():
    """The saved details, or the ones from the environment until the owner has saved any."""
    row = db.session.get(ShopDetails, ONLY_ROW)
    if row is not None:
        return {"name": row.name, "address": row.address, "phone": row.phone}
    config = current_app.config
    return {
        "name": config["SHOP_NAME"] or "ToolLedger",
        "address": config["SHOP_ADDRESS"] or None,
        "phone": config["SHOP_PHONE"] or None,
    }


def update_shop(*, name, address, phone, created_by_id):
    before = get_shop()
    after = {"name": name, "address": address, "phone": phone}
    db.session.merge(ShopDetails(id=ONLY_ROW, **after))
    db.session.add(
        AuditLog(
            action="update_shop",
            entity_type="shop",
            entity_id=ONLY_ROW,
            reason="Shop details updated",
            details=f"{before} -> {after}",
            created_by_id=created_by_id,
        )
    )
    db.session.commit()
    return after
