"""The JSON API, served under /api/v1. Routes parse input, call app/services and serialize the result."""

from flask import Blueprint, jsonify, request
from werkzeug.routing import IntegerConverter

from app.api.errors import error_response, register_error_handlers
from app.api.parsing import MAX_ID

API_PREFIX = "/api/v1"
# Browsers do not let another site send this header without permission (CORS), so requiring it on every
# change blocks cross-site request forgery.
CLIENT_HEADER = "X-Requested-With"
CLIENT_NAME = "ToolLedger"


class IdConverter(IntegerConverter):
    """Ids in paths. One that PostgreSQL's integer cannot hold is not found, rather than a database error."""

    def __init__(self, map, **options):
        super().__init__(map, **{"max": MAX_ID, **options})


def register_api(app):
    app.url_map.converters["int"] = IdConverter
    from app.api import auth, backups, customers, dashboard, items, rentals, sales, shop, users

    api = Blueprint("api", __name__)

    @api.before_request
    def require_client_header():
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return None
        if request.headers.get(CLIENT_HEADER) != CLIENT_NAME:
            return error_response(403, "bad_client", "This request did not come from the ToolLedger app.")
        return None

    @api.after_request
    def no_store(response):
        response.headers["Cache-Control"] = "no-store"
        return response

    @api.get("/health")
    def health():
        return jsonify({"status": "ok"})

    for module in (auth, backups, customers, dashboard, items, rentals, sales, shop, users):
        api.register_blueprint(module.bp)

    app.register_blueprint(api, url_prefix=API_PREFIX)
    register_error_handlers(app)
