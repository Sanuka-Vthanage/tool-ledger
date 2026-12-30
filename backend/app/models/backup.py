from datetime import datetime, timezone

from app.extensions import db


class BackupLink(db.Model):
    """The Google Drive that backups go to. There is one row, with id 1, while a Drive is linked."""

    __tablename__ = "backup_link"

    id = db.Column(db.Integer, primary_key=True)
    # Never sent to the browser, and left out of the backups themselves (services/backups.py).
    refresh_token = db.Column(db.Text, nullable=False)
    account_email = db.Column(db.String(320), nullable=True)
    folder_id = db.Column(db.String(200), nullable=False)
    needs_reconnect = db.Column(db.Boolean, nullable=False, default=False)
    connected_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class BackupRun(db.Model):
    """One backup, from being asked for to its file in Drive and that file's removal."""

    __tablename__ = "backup_runs"

    STATUS_QUEUED = "queued"
    STATUS_RUNNING = "running"
    STATUS_DONE = "done"
    STATUS_FAILED = "failed"

    id = db.Column(db.Integer, primary_key=True)
    trigger = db.Column(db.String(20), nullable=False)  # "nightly" or "manual"
    status = db.Column(db.String(20), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    finished_at = db.Column(db.DateTime(timezone=True), nullable=True)
    file_id = db.Column(db.String(200), nullable=True)
    file_name = db.Column(db.String(120), nullable=True)
    size_bytes = db.Column(db.BigInteger, nullable=True)
    error = db.Column(db.Text, nullable=True)
    removed_at = db.Column(db.DateTime(timezone=True), nullable=True)
