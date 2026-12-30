from flask import Blueprint, jsonify
from flask_login import current_user

from app.api.parsing import Body
from app.services.auth import login_only, roles_required
from app.services.shop import get_shop, update_shop

bp = Blueprint("shop", __name__, url_prefix="/shop")


@bp.get("")
@login_only
def detail():
    return jsonify(get_shop())


@bp.put("")
@roles_required()
def update():
    body = Body()
    name = body.text("name", max_length=120, required=True)
    address = body.text("address", max_length=500)
    phone = body.text("phone", max_length=60)
    body.done()
    return jsonify(update_shop(name=name, address=address, phone=phone, created_by_id=current_user.id))
