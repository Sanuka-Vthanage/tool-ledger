from flask import current_app, g, jsonify, session
from sqlalchemy.exc import DataError, IntegrityError
from werkzeug.exceptions import HTTPException

from app.extensions import db
from app.services.login_limits import TooManyAttempts

MESSAGES = {
    400: ("bad_request", "The request could not be read."),
    401: ("unauthenticated", "Please sign in."),
    403: ("forbidden", "Your role does not allow this."),
    404: ("not_found", "That record was not found."),
    405: ("method_not_allowed", "That action is not available here."),
    409: ("conflict", "Someone else changed this at the same time. Reload the page and try again."),
    415: ("bad_request", "The request could not be read."),
    413: ("too_large", "The request is too large."),
}


def error_response(status, code, message, fields=None):
    body = {"error": {"code": code, "message": message, "fields": fields or {}}}
    response = jsonify(body)
    response.status_code = status
    return response


def _sentence(text):
    text = (text or "").strip() or "That is not valid."
    text = text[0].upper() + text[1:]
    return text if text[-1] in ".!?" else text + "."


def register_error_handlers(app):
    @app.errorhandler(HTTPException)
    def http_error(error):
        if error.code == 401 and g.get("session_ended"):
            session.clear()  # Say it once; after that the browser is simply signed out.
            return error_response(401, "session_expired", "Your session has ended. Please sign in again.")
        code, message = MESSAGES.get(error.code, ("error", error.name))
        return error_response(error.code or 500, code, message)

    # Every business rule in app/services raises ValueError (or a subclass) with a message meant for people.
    @app.errorhandler(ValueError)
    def validation_error(error):
        db.session.rollback()
        # A subclass from a library (a decoding error, say) is a bug, not a message for people.
        if type(error) is ValueError or type(error).__module__.startswith("app."):
            return error_response(400, "invalid", _sentence(str(error)), getattr(error, "errors", None))
        return unexpected_error(error)

    @app.errorhandler(PermissionError)
    def permission_error(error):
        db.session.rollback()
        return error_response(403, "forbidden", _sentence(str(error)))

    @app.errorhandler(TooManyAttempts)
    def too_many_attempts(error):
        response = error_response(429, "too_many_attempts", str(error))
        response.headers["Retry-After"] = str(error.seconds)
        return response

    @app.errorhandler(IntegrityError)
    def conflict(error):
        db.session.rollback()
        current_app.logger.warning("Database refused a change", exc_info=error)
        return error_response(409, *MESSAGES[409])

    @app.errorhandler(DataError)
    def bad_value(error):
        db.session.rollback()
        current_app.logger.warning("Database refused a value", exc_info=error)
        return error_response(400, "invalid", "A value is too large or not valid.")

    @app.errorhandler(Exception)
    def unexpected_error(error):
        db.session.rollback()
        current_app.logger.error("Unhandled error", exc_info=error)
        return error_response(500, "server_error", "Something went wrong on the server. Reload the page to see what was saved, then try again.")
