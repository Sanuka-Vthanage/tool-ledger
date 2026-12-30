from decimal import Decimal
from datetime import datetime, timezone

from app.extensions import db
from app.models.public_id import PublicIdMixin


class Item(PublicIdMixin, db.Model):
    __tablename__ = "items"

    DEFAULT_LOW_STOCK_LEVEL = 5

    id = db.Column(db.Integer, primary_key=True)
    sku = db.Column(db.String(60), unique=True, nullable=False, index=True)
    name = db.Column(db.String(160), nullable=False)
    description = db.Column(db.Text, nullable=True)
    sale_price = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    rent_daily_rate = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    rent_weekly_rate = db.Column(db.Numeric(12, 2), nullable=True)
    rent_monthly_rate = db.Column(db.Numeric(12, 2), nullable=True)
    deposit_amount = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    stock_on_hand = db.Column(db.Integer, nullable=False, default=0)
    # Goods for sale are listed as running low at this many or fewer. At 0, only once none are left.
    low_stock_level = db.Column(
        db.Integer, nullable=False, default=DEFAULT_LOW_STOCK_LEVEL, server_default=str(DEFAULT_LOW_STOCK_LEVEL)
    )
    can_sell = db.Column(db.Boolean, nullable=False, default=True)
    can_rent = db.Column(db.Boolean, nullable=False, default=True)
    active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    stock_movements = db.relationship("StockMovement", back_populates="item")
