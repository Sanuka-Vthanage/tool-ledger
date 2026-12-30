from datetime import datetime, timezone
from decimal import Decimal

from app.extensions import db


class RentalReturn(db.Model):
    __tablename__ = "rental_returns"

    CONDITION_OK = "ok"
    CONDITION_DAMAGED = "damaged"
    CONDITION_LOST = "lost"

    id = db.Column(db.Integer, primary_key=True)
    rental_id = db.Column(db.Integer, db.ForeignKey("rentals.id"), nullable=False, index=True)
    returned_at = db.Column(db.DateTime(timezone=True), nullable=False)
    returned_by = db.Column(db.String(120), nullable=True)
    note = db.Column(db.Text, nullable=True)
    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    voided = db.Column(db.Boolean, nullable=False, default=False)
    void_reason = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    rental = db.relationship("Rental", back_populates="returns")
    lines = db.relationship("RentalReturnLine", back_populates="rental_return", cascade="all, delete-orphan")
    created_by = db.relationship("User")


class RentalReturnLine(db.Model):
    __tablename__ = "rental_return_lines"

    id = db.Column(db.Integer, primary_key=True)
    return_id = db.Column(db.Integer, db.ForeignKey("rental_returns.id"), nullable=False, index=True)
    rental_item_id = db.Column(db.Integer, db.ForeignKey("rental_items.id"), nullable=False, index=True)
    qty = db.Column(db.Integer, nullable=False)
    condition = db.Column(db.String(20), nullable=False)
    days_charged = db.Column(db.Integer, nullable=False)
    charge = db.Column(db.Numeric(12, 2), nullable=False)
    damage_charge = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))

    rental_return = db.relationship("RentalReturn", back_populates="lines")
    rental_item = db.relationship("RentalItem", back_populates="return_lines")


class Payment(db.Model):
    __tablename__ = "payments"

    KIND_PAYMENT = "payment"
    KIND_DEPOSIT_HELD = "deposit_held"
    KIND_DEPOSIT_REFUND = "deposit_refund"
    # Credit handed back to the customer. The amount is negative.
    KIND_REFUND = "refund"
    # What counts towards the bill and as income.
    BILL_KINDS = (KIND_PAYMENT, KIND_REFUND)

    id = db.Column(db.Integer, primary_key=True)
    rental_id = db.Column(db.Integer, db.ForeignKey("rentals.id"), nullable=True, index=True)
    sale_id = db.Column(db.Integer, db.ForeignKey("sales.id"), nullable=True, index=True)
    amount = db.Column(db.Numeric(12, 2), nullable=False)
    method = db.Column(db.String(30), nullable=False)
    department = db.Column(db.String(20), nullable=True, index=True)
    kind = db.Column(db.String(30), nullable=False, default=KIND_PAYMENT)
    paid_by = db.Column(db.String(120), nullable=True)
    reference = db.Column(db.String(100), nullable=True)
    paid_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    note = db.Column(db.Text, nullable=True)
    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    voided = db.Column(db.Boolean, nullable=False, default=False)
    void_reason = db.Column(db.Text, nullable=True)
    source_payment_id = db.Column(db.Integer, db.ForeignKey("payments.id"), nullable=True, index=True)
    allocation_group_id = db.Column(db.Integer, db.ForeignKey("payments.id"), nullable=True, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    rental = db.relationship("Rental", back_populates="payments")
    sale = db.relationship("Sale", back_populates="payments")
    created_by = db.relationship("User")
    source_payment = db.relationship("Payment", remote_side=[id], foreign_keys=[source_payment_id])
    allocation_group = db.relationship("Payment", remote_side=[id], foreign_keys=[allocation_group_id])
