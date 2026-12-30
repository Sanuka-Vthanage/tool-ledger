from flask import Blueprint, abort, jsonify
from flask_login import current_user

from app.api import serializers
from app.api.auth import start_session
from app.api.parsing import Body
from app.extensions import db
from app.models.user import User
from app.services import users
from app.services.auth import roles_required

bp = Blueprint("users", __name__, url_prefix="/users")


@bp.get("")
@roles_required()
def list_users():
    return jsonify([serializers.user(row) for row in users.list_users()])


@bp.post("")
@roles_required()
def create():
    body = Body()
    user = users.create_user(
        username=body.text("username"),
        full_name=body.text("full_name"),
        role=body.text("role"),
        password=body.secret("password"),
        created_by_id=current_user.id,
    )
    return jsonify(serializers.user(user)), 201


@bp.put("/<int:user_id>")
@roles_required()
def update(user_id):
    db.session.get(User, user_id) or abort(404)
    body = Body()
    full_name = body.text("full_name")
    role = body.text("role")
    active = body.flag("active", True)
    body.done()
    user = users.update_user(user_id, full_name=full_name, role=role, active=active, created_by_id=current_user.id)
    return jsonify(serializers.user(user))


@bp.post("/<int:user_id>/password")
@roles_required()
def reset_password(user_id):
    db.session.get(User, user_id) or abort(404)
    is_self = user_id == current_user.id
    user = users.reset_password(user_id, password=Body().secret("password"), created_by_id=current_user.id)
    if is_self:
        return start_session(user)  # A new password ends every session; open one here again.
    return jsonify(serializers.user(user))
