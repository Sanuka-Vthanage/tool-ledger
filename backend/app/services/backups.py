"""Copies of the database in the owner's Google Drive. The web app only queues them; the backup-worker command makes them."""

import os
import shlex
import subprocess
import tempfile
import time
from datetime import datetime, timedelta, timezone

from flask import current_app
from sqlalchemy.engine import make_url

from app.extensions import db
from app.models.audit import AuditLog
from app.models.backup import BackupLink, BackupRun
from app.services import google_drive
from app.services.google_drive import AccessLost, DriveError
from app.services.invoices import COLOMBO, as_utc

ONLY_ROW = 1
# Their rows stay out of every backup: the key to the Drive itself, and sessions that must not come back on a restore.
LEFT_OUT = ("backup_link", "user_sessions", "login_attempts")
RETRY_AFTER = timedelta(hours=1)
OVERDUE_AFTER = timedelta(hours=48)
# A queued backup starts within a minute, or after the one before it.
STALLED_AFTER = timedelta(minutes=5)
KEEP_NEWEST = 30
KEEP_MONTHS = 12
DUMP_TIMEOUT = 3600
CHECK_EVERY = 60
RECENT = 5
WAITING = (BackupRun.STATUS_QUEUED, BackupRun.STATUS_RUNNING)


class DumpError(Exception):
    """The copy could not be made, with a message meant for people."""


def _now():
    return datetime.now(timezone.utc)


def _link():
    return db.session.get(BackupLink, ONLY_ROW)


def _audit(action, reason, user_id, details=None):
    db.session.add(
        AuditLog(action=action, entity_type="backup", reason=reason, details=details, created_by_id=user_id)
    )


def _newest(*statuses):
    return BackupRun.query.filter(BackupRun.status.in_(statuses)).order_by(BackupRun.id.desc()).first()


# ---- what the owner sees and does ------------------------------------------------------------------------------


def get_status(now=None):
    now = as_utc(now) or _now()
    link = _link()
    last = _newest(BackupRun.STATUS_DONE)
    waiting = _newest(*WAITING)
    return {
        "configured": google_drive.configured(),
        "link": link,
        "hour": current_app.config["BACKUP_HOUR"],
        "last_success": last,
        "in_progress": waiting is not None,
        "stalled": waiting is not None
        and waiting.status == BackupRun.STATUS_QUEUED
        and now - as_utc(waiting.created_at) > STALLED_AFTER,
        "overdue": link is not None
        and now - max(as_utc(link.connected_at), as_utc(last.finished_at) if last else as_utc(link.connected_at))
        > OVERDUE_AFTER,
        "recent": BackupRun.query.order_by(BackupRun.id.desc()).limit(RECENT).all(),
    }


def connect(code, *, created_by_id):
    access_token, refresh_token = google_drive.exchange_code(code)
    email = google_drive.account_email(access_token)
    folder_id = google_drive.find_or_create_folder(access_token)
    db.session.merge(
        BackupLink(
            id=ONLY_ROW,
            refresh_token=refresh_token,
            account_email=email,
            folder_id=folder_id,
            needs_reconnect=False,
            connected_at=_now(),
        )
    )
    _audit("connect_backup", "Google Drive linked for backups", created_by_id, email)
    db.session.commit()


def disconnect(*, created_by_id):
    """Forgets the Drive. The files in it stay."""
    link = _link()
    if link is None:
        return
    refresh_token, email = link.refresh_token, link.account_email
    db.session.delete(link)
    _audit("disconnect_backup", "Google Drive unlinked", created_by_id, email)
    db.session.commit()
    try:
        google_drive.revoke(refresh_token)
    except DriveError:
        pass  # Already logged. The token is gone from here either way.


def request_run(*, created_by_id):
    link = _link()
    if link is None:
        raise ValueError("Connect Google Drive first.")
    if link.needs_reconnect:
        raise ValueError("Google Drive is no longer linked. Connect it again.")
    if _newest(*WAITING) is None:
        db.session.add(BackupRun(trigger="manual", status=BackupRun.STATUS_QUEUED))
        _audit("run_backup", "Backup asked for", created_by_id)
        db.session.commit()


# ---- the worker ------------------------------------------------------------------------------------------------


def last_slot(now):
    """The latest moment a nightly backup should have started."""
    local = as_utc(now).astimezone(COLOMBO)
    slot = local.replace(hour=current_app.config["BACKUP_HOUR"], minute=0, second=0, microsecond=0)
    return as_utc(slot if slot <= local else slot - timedelta(days=1))


def is_due(link, now):
    """True from each night's hour until a backup succeeds, and right after a Drive is linked."""
    runs = BackupRun.query.filter(BackupRun.created_at >= link.connected_at).order_by(BackupRun.id.desc())
    done = runs.filter(BackupRun.status == BackupRun.STATUS_DONE).first()
    if done is not None and as_utc(done.created_at) >= last_slot(now):
        return False
    latest = runs.first()
    failed_lately = (
        latest is not None
        and latest.status == BackupRun.STATUS_FAILED
        and now - as_utc(latest.finished_at) < RETRY_AFTER
    )
    return not failed_lately


def _fail(run, message):
    run.status = BackupRun.STATUS_FAILED
    run.error = message
    run.finished_at = _now()


def fail_interrupted():
    """A backup still marked as running when the worker starts was cut off."""
    for run in BackupRun.query.filter_by(status=BackupRun.STATUS_RUNNING):
        _fail(run, "The backup was interrupted.")
    db.session.commit()


def tick(now=None):
    """Makes one backup if one was asked for or is due. Returns it, or None."""
    now = as_utc(now) or _now()
    link = _link()
    run = BackupRun.query.filter_by(status=BackupRun.STATUS_QUEUED).order_by(BackupRun.id).first()
    if link is None or link.needs_reconnect or not google_drive.configured():
        if run is not None:
            _fail(run, "Google Drive is not linked.")
            db.session.commit()
        return None
    if run is None:
        if not is_due(link, now):
            return None
        run = BackupRun(trigger="nightly", created_at=now)
        db.session.add(run)
    run.status = BackupRun.STATUS_RUNNING
    # Read before the commit, so that no transaction stays open while the copy is made.
    refresh_token, folder_id = link.refresh_token, link.folder_id
    db.session.commit()
    _run(run, refresh_token, folder_id, now)
    return run


def _run(run, refresh_token, folder_id, now):
    path = None
    try:
        handle, path = tempfile.mkstemp(prefix="toolledger-", suffix=".dump")
        os.close(handle)
        dump_database(path)
        name = f"toolledger-{now.astimezone(COLOMBO):%Y-%m-%d-%H%M}.dump"
        access_token = google_drive.get_access_token(refresh_token)
        if not google_drive.folder_exists(access_token, folder_id):
            folder_id = google_drive.find_or_create_folder(access_token)
            BackupLink.query.filter_by(refresh_token=refresh_token).update({"folder_id": folder_id})
            db.session.commit()
        run.file_id = google_drive.upload(access_token, path, name=name, folder_id=folder_id)
        run.file_name = name
        run.size_bytes = os.path.getsize(path)
        run.status = BackupRun.STATUS_DONE
        run.finished_at = _now()
        db.session.commit()
    except Exception as error:
        db.session.rollback()
        known = isinstance(error, (DriveError, DumpError))
        current_app.logger.error("Backup failed: %s", error, exc_info=None if known else error)
        if isinstance(error, AccessLost):
            # Only the link that failed: the owner may have made a new one meanwhile.
            BackupLink.query.filter_by(refresh_token=refresh_token).update({"needs_reconnect": True})
        _fail(run, str(error) if known else "Something went wrong on the server. Its log says more.")
        db.session.commit()
        return
    finally:
        if path is not None:
            os.unlink(path)
    current_app.logger.info("Backup saved to Google Drive: %s", run.file_name)
    remove_old(access_token)


def dump_database(path):
    """Writes the database to a file that pg_restore can read."""
    url = make_url(current_app.config["SQLALCHEMY_DATABASE_URI"])
    command = [
        *shlex.split(current_app.config["PG_DUMP"]),
        "--format=custom",
        "--no-owner",
        "--no-password",
        *(f"--exclude-table-data=public.{table}" for table in LEFT_OUT),
        f"--host={url.host}",
        f"--port={url.port or 5432}",
        f"--username={url.username}",
        f"--dbname={url.database}",
    ]
    env = {**os.environ, "PGPASSWORD": url.password or ""}
    try:
        with open(path, "wb") as file:
            result = subprocess.run(
                command, stdin=subprocess.DEVNULL, stdout=file, stderr=subprocess.PIPE, env=env, timeout=DUMP_TIMEOUT
            )
    except (OSError, subprocess.TimeoutExpired) as error:
        current_app.logger.error("pg_dump did not run", exc_info=error)
        raise DumpError("The copy of the database could not be made. The server's log says more.") from error
    with open(path, "rb") as file:
        complete = result.returncode == 0 and file.read(5) == b"PGDMP"
    if not complete:
        current_app.logger.error("pg_dump failed: %s", result.stderr.decode(errors="replace")[:2000])
        raise DumpError("The copy of the database could not be made. The server's log says more.")


def pick_old(runs):
    """Of the backups given, newest first, those not worth keeping: all but the newest and the first of each month."""
    first_of_month = {}
    for run in runs:
        first_of_month[as_utc(run.created_at).astimezone(COLOMBO).strftime("%Y-%m")] = run.id
    monthly = [first_of_month[month] for month in sorted(first_of_month, reverse=True)[:KEEP_MONTHS]]
    keep = {run.id for run in runs[:KEEP_NEWEST]} | set(monthly)
    return [run for run in runs if run.id not in keep]


def remove_old(access_token):
    """Only files listed in backup_runs, so that nothing else in the Drive is ever touched."""
    kept = BackupRun.query.filter_by(status=BackupRun.STATUS_DONE, removed_at=None).order_by(
        BackupRun.created_at.desc(), BackupRun.id.desc()
    )
    for run in pick_old(kept.all()):
        try:
            google_drive.delete(access_token, run.file_id)
        except DriveError:
            return  # Already logged. The next backup tries again.
        run.removed_at = _now()
        db.session.commit()


def run_worker():
    started = False
    while True:
        try:
            if not started:
                fail_interrupted()
                started = True
            tick()
        except Exception as error:  # The database may be restarting; the worker must outlive that.
            current_app.logger.error("Backup worker", exc_info=error)
            db.session.rollback()
        db.session.remove()
        time.sleep(CHECK_EVERY)
