import os
from datetime import timedelta
from decimal import ROUND_HALF_UP

DEFAULT_SECRET_KEYS = {"", "change-me", "dev-secret-change-me"}


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me")
    PRODUCTION = os.environ.get("FLASK_ENV", "").lower() == "production"
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        "postgresql+psycopg2://toolledger:toolledger@localhost:5432/toolledger",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}

    SESSION_COOKIE_NAME = "toolledger_session"
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    # Secure cookies need HTTPS. Set COOKIE_SECURE=0 only to try the production build over plain http.
    SESSION_COOKIE_SECURE = PRODUCTION and os.environ.get("COOKIE_SECURE", "1") != "0"
    PERMANENT_SESSION_LIFETIME = timedelta(days=7)
    MAX_CONTENT_LENGTH = 1024 * 1024

    MONEY_QUANT = "0.01"
    MONEY_ROUNDING = ROUND_HALF_UP
    WEEK_START = 0

    # Printed at the top of invoices.
    SHOP_NAME = os.environ.get("SHOP_NAME", "")
    SHOP_ADDRESS = os.environ.get("SHOP_ADDRESS", "")
    SHOP_PHONE = os.environ.get("SHOP_PHONE", "")


class TestConfig(Config):
    TESTING = True
    PRODUCTION = False
    SESSION_COOKIE_SECURE = False
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "TEST_DATABASE_URL", "sqlite+pysqlite:///:memory:"
    )
    SECRET_KEY = "test-secret"
    SQLALCHEMY_ENGINE_OPTIONS = {
        "connect_args": {"check_same_thread": False, "timeout": 30}
    }
