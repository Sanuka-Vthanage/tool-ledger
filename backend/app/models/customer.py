from datetime import datetime, timezone

from app.extensions import db
from app.models.public_id import PublicIdMixin


class Customer(PublicIdMixin, db.Model):
    __tablename__ = "customers"

    TITLES = ("Mr.", "Mrs.", "Miss", "Ms.", "Dr.", "Eng.", "Rev.", "Other")

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(20), nullable=True)
    name = db.Column(db.String(120), nullable=True, index=True)
    id_number = db.Column(db.String(60), nullable=True)
    address = db.Column(db.Text, nullable=True)
    phone = db.Column(db.String(40), nullable=True)
    whatsapp = db.Column(db.String(40), nullable=True)
    company_name = db.Column(db.String(160), nullable=True)
    company_address = db.Column(db.Text, nullable=True)
    site_address = db.Column(db.Text, nullable=True)
    notes = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    sales = db.relationship("Sale", back_populates="customer")
    rentals = db.relationship("Rental", back_populates="customer")

    @property
    def display_name(self):
        name = (self.name or "").strip()
        if name:
            title = (self.title or "").strip()
            return f"{title} {name}".strip() if title else name
        company = (self.company_name or "").strip()
        if company:
            return company
        phone = (self.phone or "").strip()
        if phone:
            return phone
        return f"Customer #{self.id}" if self.id else "Customer"
