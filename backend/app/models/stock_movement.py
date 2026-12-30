from datetime import datetime, timezone

from app.extensions import db


class StockMovement(db.Model):
    __tablename__ = "stock_movements"

    REASON_PURCHASE = "purchase"
    REASON_OPENING_STOCK = "opening_stock"
    REASON_SALE = "sale"
    REASON_RENT_OUT = "rent_out"
    REASON_RENT_RETURN = "rent_return"
    REASON_RENT_RETURN_VOID = "rent_return_void"
    REASON_DAMAGE_VOID = "damage_void"
    REASON_ADJUSTMENT = "adjustment"
    REASON_DAMAGE = "damage"
    REASON_SALE_VOID = "sale_void"

    DEPT_SALES = "sales"
    DEPT_RENTAL = "rental"

    id = db.Column(db.Integer, primary_key=True)
    item_id = db.Column(db.Integer, db.ForeignKey("items.id"), nullable=False, index=True)
    quantity_delta = db.Column(db.Integer, nullable=False)
    reason = db.Column(db.String(40), nullable=False)
    department = db.Column(db.String(20), nullable=False)
    ref_type = db.Column(db.String(40), nullable=True)
    ref_id = db.Column(db.Integer, nullable=True)
    note = db.Column(db.String(255), nullable=True)
    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    item = db.relationship("Item", back_populates="stock_movements")
    created_by = db.relationship("User")
