from datetime import datetime, timezone

from app.extensions import db


class ShopDetails(db.Model):
    """What invoices show about the shop. There is one row, with id 1, once the owner has saved it."""

    __tablename__ = "shop_details"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    address = db.Column(db.String(500), nullable=True)
    phone = db.Column(db.String(60), nullable=True)
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
