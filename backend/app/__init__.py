from dotenv import load_dotenv
from flask import Flask, g, request, session
from werkzeug.middleware.proxy_fix import ProxyFix

from app.extensions import db, login_manager, migrate


def create_app(config_class="config.Config"):
    load_dotenv()
    app = Flask(__name__, static_folder=None)
    app.config.from_object(config_class)

    if app.config.get("PRODUCTION"):
        from config import DEFAULT_SECRET_KEYS

        if app.config["SECRET_KEY"] in DEFAULT_SECRET_KEYS:
            raise RuntimeError("Set SECRET_KEY to a long random value before running in production.")

    if app.config["TRUSTED_PROXIES"]:
        # Sign-in limits need the visitor's own address, not the proxy's.
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=app.config["TRUSTED_PROXIES"], x_proto=0, x_host=0)

    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)

    from app import models  # noqa: F401

    @login_manager.user_loader
    def load_user(session_id):
        from app.models.user import User
        from app.services import sessions

        user = User.from_session_id(session_id)
        # The app sends X-Idle when nobody has touched it for a while, so its own refreshes do not keep a session open.
        in_use = "X-Idle" not in request.headers
        if user is None or sessions.check(session.get("token"), in_use=in_use) != user.id:
            g.session_ended = True
            return None
        return user

    from app.api import register_api

    register_api(app)

    @app.cli.command("backup-worker")
    def backup_worker():
        """Makes the nightly backups, and those asked for in Settings. Run exactly one."""
        from app.services.backups import run_worker

        app.logger.setLevel("INFO")
        run_worker()

    return app
