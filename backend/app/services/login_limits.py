"""Slows down password guessing. Kept in the database because the API runs in more than one process."""

import math
from datetime import datetime, timedelta, timezone

from flask import current_app

from app.extensions import db
from app.models.session import LoginAttempt
from app.services.invoices import as_utc

WINDOW = timedelta(minutes=15)
PER_ACCOUNT = 5
# A whole shop can share one address, so this is higher.
PER_ADDRESS = 30


class TooManyAttempts(Exception):
    def __init__(self, seconds):
        self.seconds = max(1, math.ceil(seconds))
        minutes = math.ceil(self.seconds / 60)
        super().__init__(f"Too many attempts. Try again in {minutes} {'minute' if minutes == 1 else 'minutes'}.")


def _key(username, ip):
    return (username or "").casefold()[:80], (ip or "unknown")[:64]


def begin(username, ip):
    """Counts an attempt before the password is checked, so that parallel guesses count too. Call clear() if it was right."""
    username, ip = _key(username, ip)
    now = datetime.now(timezone.utc)
    LoginAttempt.query.filter(LoginAttempt.created_at < now - WINDOW).delete(synchronize_session=False)
    recent = LoginAttempt.query.filter_by(ip=ip).order_by(LoginAttempt.created_at.desc(), LoginAttempt.id.desc())
    for rows, limit in ((recent.filter_by(username=username), PER_ACCOUNT), (recent, PER_ADDRESS)):
        # Allowed again once the oldest of the last `limit` attempts leaves the window.
        oldest = rows.offset(limit - 1).first()
        if oldest is not None:
            wait = (as_utc(oldest.created_at) + WINDOW - now).total_seconds()
            db.session.commit()
            current_app.logger.warning("Sign-in blocked after too many attempts: username=%r ip=%s", username, ip)
            raise TooManyAttempts(wait)
    db.session.add(LoginAttempt(username=username, ip=ip, created_at=now))
    db.session.commit()


def clear(username, ip):
    username, ip = _key(username, ip)
    LoginAttempt.query.filter_by(username=username, ip=ip).delete(synchronize_session=False)
    db.session.commit()
