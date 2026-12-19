from datetime import datetime, timezone

from sqlalchemy import UniqueConstraint

from app.extensions import db


class InvoiceCounter(db.Model):
    __tablename__ = "invoice_counters"
    __table_args__ = (
        UniqueConstraint("prefix", "year", name="uq_invoice_counters_prefix_year"),
    )

    id = db.Column(db.Integer, primary_key=True)
    prefix = db.Column(db.String(4), nullable=False)
    year = db.Column(db.Integer, nullable=False)
    last_value = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
