from flask import Blueprint, current_app, jsonify, request, session
from flask_login import current_user, login_user, logout_user

from app.api import serializers
from app.api.errors import error_response
from app.api.parsing import Body
from app.models.user import User
from app.services import login_limits, sessions, users
from app.services.auth import login_only

bp = Blueprint("auth", __name__)


def start_session(user):
    """Signs this browser in with a new session, ending the one it had."""
    sessions.end(session.get("token"))
    session.clear()
    session["token"] = sessions.start(user.id)
    session.permanent = True
    login_user(user)
    return jsonify(serializers.user(user))


@bp.get("/auth/status")
def status():
    return jsonify({"setup_needed": users.setup_needed()})


@bp.post("/auth/setup")
def setup():
    """Creates the owner account on a fresh install, and signs in."""
    if not users.setup_needed():
        return error_response(409, "already_set_up", "ToolLedger is already set up. Please sign in.")
    body = Body()
    user = users.create_user(
        username=body.text("username"),
        full_name=body.text("full_name"),
        role=User.ROLE_OWNER,
        password=body.secret("password"),
    )
    return start_session(user), 201


@bp.post("/auth/login")
def login():
    body = Body()
    username = body.text("username") or ""
    body.done()
    login_limits.begin(username, request.remote_addr)
    user = users.authenticate(username, body.secret("password"))
    if user is None:
        current_app.logger.warning("Failed sign-in: username=%r ip=%s", username[:80], request.remote_addr)
        return error_response(400, "bad_credentials", "That username and password do not match.")
    login_limits.clear(username, request.remote_addr)
    return start_session(user)


@bp.post("/auth/logout")
def logout():
    sessions.end(session.get("token"))
    logout_user()
    session.clear()
    return "", 204


@bp.post("/auth/password")
@login_only
def change_password():
    body = Body()
    username = current_user.username
    login_limits.begin(username, request.remote_addr)
    try:
        user = users.change_own_password(
            current_user._get_current_object(),
            current_password=body.secret("current_password"),
            new_password=body.secret("new_password"),
        )
    except users.UserValidationError as error:
        if "current_password" not in error.errors:
            login_limits.clear(username, request.remote_addr)
        raise
    login_limits.clear(username, request.remote_addr)
    return start_session(user)


@bp.get("/me")
@login_only
def me():
    return jsonify(serializers.user(current_user))


@bp.put("/me")
@login_only
def update_me():
    user = users.rename_self(current_user._get_current_object(), full_name=Body().text("full_name"))
    return jsonify(serializers.user(user))
