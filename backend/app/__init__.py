from dotenv import load_dotenv
from flask import Flask

from app.extensions import db, login_manager, migrate


def create_app(config_class="config.Config"):
    load_dotenv()
    app = Flask(__name__, static_folder=None)
    app.config.from_object(config_class)

    if app.config.get("PRODUCTION"):
        from config import DEFAULT_SECRET_KEYS

        if app.config["SECRET_KEY"] in DEFAULT_SECRET_KEYS:
            raise RuntimeError("Set SECRET_KEY to a long random value before running in production.")

    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)

    from app import models  # noqa: F401

    @login_manager.user_loader
    def load_user(session_id):
        from app.models.user import User

        return User.from_session_id(session_id)

    from app.api import register_api

    register_api(app)
    return app
