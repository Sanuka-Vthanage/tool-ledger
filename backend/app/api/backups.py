import hmac
import secrets

from flask import Blueprint, current_app, jsonify, redirect, request, session
from flask_login import current_user

from app.api import serializers
from app.services import backups, google_drive
from app.services.auth import roles_required

bp = Blueprint("backups", __name__, url_prefix="/backups")

STATE = "drive_state"


@bp.get("")
@roles_required()
def detail():
    return jsonify(serializers.backup_status(backups.get_status()))


@bp.post("/run")
@roles_required()
def run():
    backups.request_run(created_by_id=current_user.id)
    return detail()


@bp.post("/disconnect")
@roles_required()
def disconnect():
    backups.disconnect(created_by_id=current_user.id)
    return detail()


@bp.post("/google/start")
@roles_required()
def start():
    if not google_drive.configured():
        raise ValueError("Google Drive is not set up on the server yet.")
    session[STATE] = secrets.token_urlsafe(32)
    return jsonify({"url": google_drive.consent_url(session[STATE]), "app_url": current_app.config["PUBLIC_URL"]})


@bp.get("/google/callback")
@roles_required()
def callback():
    """Where Google sends the browser back to, so it answers with a page of the app and not with JSON."""
    # Without the check, a link from someone else could send this shop's backups to their Drive.
    expected = session.pop(STATE, None)
    given = request.args.get("state", "")
    if not expected or not hmac.compare_digest(expected.encode(), given.encode()):
        return _back("failed")
    if request.args.get("error"):
        return _back("denied")
    try:
        backups.connect(request.args.get("code", ""), created_by_id=current_user.id)
    except google_drive.DriveError as error:
        current_app.logger.warning("Google Drive was not linked: %s", error)
        return _back("failed")
    return _back("connected")


def _back(result):
    return redirect(f"/settings?drive={result}")
