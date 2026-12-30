from flask import Blueprint, current_app, jsonify, session
from flask_login import current_user, login_user, logout_user

from app.api import serializers
from app.api.errors import error_response
from app.api.parsing import Body
from app.models.user import User
from app.services import users
from app.services.auth import login_only

bp = Blueprint("auth", __name__)


def _start_session(user):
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
    return _start_session(user), 201


@bp.post("/auth/login")
def login():
    body = Body()
    username = body.text("username") or ""
    user = User.query.filter_by(username=username).first()
    if user is None or not user.active or not user.check_password(body.secret("password")):
        return error_response(400, "bad_credentials", "That username and password do not match.")
    return _start_session(user)


@bp.post("/auth/logout")
def logout():
    logout_user()
    return "", 204


@bp.post("/auth/password")
@login_only
def change_password():
    body = Body()
    user = users.change_own_password(
        current_user._get_current_object(),
        current_password=body.secret("current_password"),
        new_password=body.secret("new_password"),
    )
    return _start_session(user)


@bp.get("/me")
@login_only
def me():
    return jsonify(serializers.user(current_user))


@bp.get("/shop")
@login_only
def shop():
    config = current_app.config
    return jsonify(
        {
            "name": config["SHOP_NAME"] or "ToolLedger",
            "address": config["SHOP_ADDRESS"] or None,
            "phone": config["SHOP_PHONE"] or None,
        }
    )
