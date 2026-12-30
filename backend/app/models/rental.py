from decimal import Decimal
from datetime import datetime, timezone

from app.extensions import db
from app.models.public_id import PublicIdMixin


class Rental(PublicIdMixin, db.Model):
    __tablename__ = "rentals"

    STATUS_ACTIVE = "active"
    STATUS_PARTIALLY_RETURNED = "partially_returned"
    STATUS_RETURNED_UNPAID = "returned_unpaid"
    STATUS_PAID = "paid"
    STATUS_CANCELLED = "cancelled"

    id = db.Column(db.Integer, primary_key=True)
    invoice_no = db.Column(db.String(16), nullable=False, unique=True, index=True)
    customer_id = db.Column(db.Integer, db.ForeignKey("customers.id"), nullable=False)

    department = db.Column(db.String(20), nullable=False, default="rental")
    status = db.Column(db.String(20), nullable=False, default=STATUS_ACTIVE)
    rented_out_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    due_at = db.Column(db.DateTime(timezone=True), nullable=True)
    returned_at = db.Column(db.DateTime(timezone=True), nullable=True)
    paid_at = db.Column(db.DateTime(timezone=True), nullable=True)

    deposit_total = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    rental_subtotal = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    late_fee = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    damage_fee = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    total = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    amount_paid = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    payment_method = db.Column(db.String(30), nullable=True)
    note = db.Column(db.String(255), nullable=True)
    site_address = db.Column(db.Text, nullable=True)
    # Who came for the tools, when it was not the customer in person.
    taken_by = db.Column(db.String(120), nullable=True)

    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    customer = db.relationship("Customer", back_populates="rentals")
    items = db.relationship("RentalItem", back_populates="rental", cascade="all, delete-orphan")
    sale_lines = db.relationship("RentalSaleLine", back_populates="rental", cascade="all, delete-orphan")
    returns = db.relationship("RentalReturn", back_populates="rental", cascade="all, delete-orphan")
    payments = db.relationship("Payment", back_populates="rental", cascade="all, delete-orphan")
    created_by = db.relationship("User")


class RentalItem(db.Model):
    __tablename__ = "rental_items"

    id = db.Column(db.Integer, primary_key=True)
    rental_id = db.Column(db.Integer, db.ForeignKey("rentals.id"), nullable=False, index=True)
    item_id = db.Column(db.Integer, db.ForeignKey("items.id"), nullable=False)
    quantity = db.Column(db.Integer, nullable=False)
    daily_rate_snapshot = db.Column(db.Numeric(12, 2), nullable=False)
    weekly_rate_snapshot = db.Column(db.Numeric(12, 2), nullable=True)
    monthly_rate_snapshot = db.Column(db.Numeric(12, 2), nullable=True)
    deposit_snapshot = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    line_subtotal = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))

    rental = db.relationship("Rental", back_populates="items")
    item = db.relationship("Item")
    return_lines = db.relationship("RentalReturnLine", back_populates="rental_item", cascade="all, delete-orphan")
