import hashlib
import hmac
from datetime import datetime, timezone

from flask_login import UserMixin
from werkzeug.security import check_password_hash, generate_password_hash

from app.extensions import db


class User(UserMixin, db.Model):
    __tablename__ = "users"

    ROLE_OWNER = "owner"
    ROLE_CASHIER = "cashier"
    ROLE_RENTAL_CLERK = "rental_clerk"
    ROLE_STOREKEEPER = "storekeeper"
    ROLES = {ROLE_OWNER, ROLE_CASHIER, ROLE_RENTAL_CLERK, ROLE_STOREKEEPER}

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False, index=True)
    full_name = db.Column(db.String(120), nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    role = db.Column(db.String(32), nullable=False)
    active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    @property
    def is_active(self):
        return self.active

    def has_role(self, *roles):
        return self.role in roles

    def _password_mark(self):
        return hashlib.sha256(self.password_hash.encode()).hexdigest()[:16]

    def get_id(self):
        """The session id. It changes with the password, so a password change signs out every other session."""
        return f"{self.id}:{self._password_mark()}"

    @classmethod
    def from_session_id(cls, session_id):
        user_id, _, mark = str(session_id).partition(":")
        if not user_id.isdigit():
            return None
        user = db.session.get(cls, int(user_id))
        if user is None or not user.active or not hmac.compare_digest(mark, user._password_mark()):
            return None
        return user
