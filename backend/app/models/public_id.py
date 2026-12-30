import secrets
import string

from app.extensions import db

ALPHABET = string.ascii_letters + string.digits
LENGTH = 16


def new_public_id():
    return "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))


class PublicIdMixin:
    """A random id for page addresses and the API. It cannot be guessed and does not show how many records there are."""

    public_id = db.Column(db.String(LENGTH), nullable=False, unique=True, index=True, default=new_public_id)
