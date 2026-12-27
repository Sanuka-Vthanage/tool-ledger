from datetime import datetime, timezone

from app.extensions import db


class RentalSaleLine(db.Model):
    __tablename__ = "rental_sale_lines"

    id = db.Column(db.Integer, primary_key=True)
    rental_id = db.Column(db.Integer, db.ForeignKey("rentals.id"), nullable=False, index=True)
    item_id = db.Column(db.Integer, db.ForeignKey("items.id"), nullable=False, index=True)
    qty = db.Column(db.Integer, nullable=False)
    unit_price = db.Column(db.Numeric(12, 2), nullable=False)
    line_total = db.Column(db.Numeric(12, 2), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    voided = db.Column(db.Boolean, nullable=False, default=False)
    void_reason = db.Column(db.Text, nullable=True)

    rental = db.relationship("Rental", back_populates="sale_lines")
    item = db.relationship("Item")
    created_by = db.relationship("User")
