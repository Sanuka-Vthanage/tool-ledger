"""Signed-in sessions, kept in the database so that signing out, a new password or time really ends them."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import current_app

from app.extensions import db
from app.models.session import UserSession
from app.services.invoices import as_utc

# Writing the last use on every request would be wasteful.
TOUCH_EVERY = timedelta(minutes=1)


def _hash(token):
    return hashlib.sha256(str(token).encode()).hexdigest()


def _limits():
    return current_app.config["SESSION_IDLE"], current_app.config["PERMANENT_SESSION_LIFETIME"]


def start(user_id):
    """Opens a session and returns its token for the cookie. Also clears out sessions that have run out."""
    now = datetime.now(timezone.utc)
    idle, longest = _limits()
    UserSession.query.filter(
        db.or_(UserSession.last_seen_at < now - idle, UserSession.created_at < now - longest)
    ).delete(synchronize_session=False)
    token = secrets.token_urlsafe(32)
    db.session.add(UserSession(token_hash=_hash(token), user_id=user_id, created_at=now, last_seen_at=now))
    db.session.commit()
    return token


def check(token, *, in_use=True):
    """The id of the user this token signs in, or None. in_use=False does not count as using the app."""
    row = UserSession.query.filter_by(token_hash=_hash(token)).first() if token else None
    if row is None:
        return None
    now = datetime.now(timezone.utc)
    idle, longest = _limits()
    last_seen = as_utc(row.last_seen_at)
    if now - last_seen >= idle or now - as_utc(row.created_at) >= longest:
        return None
    user_id = row.user_id
    if in_use and now - last_seen >= TOUCH_EVERY:
        # An update, not a change to the row: a sign-out at the same moment may have deleted it.
        UserSession.query.filter_by(id=row.id).update({"last_seen_at": now}, synchronize_session=False)
        db.session.commit()
    return user_id


def end(token):
    if token:
        UserSession.query.filter_by(token_hash=_hash(token)).delete(synchronize_session=False)
        db.session.commit()


def end_all_for_user(user_id):
    """Part of the caller's change: it is saved when the caller commits."""
    UserSession.query.filter_by(user_id=user_id).delete(synchronize_session=False)
