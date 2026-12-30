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
    # Signed out after this long without use, and at the latest this long after signing in.
    SESSION_IDLE = timedelta(hours=2)
    PERMANENT_SESSION_LIFETIME = timedelta(hours=12)
    # How many proxies in front of the API add to X-Forwarded-For. Too high lets visitors fake their address.
    TRUSTED_PROXIES = int(os.environ.get("TRUSTED_PROXIES") or 0)
    MAX_CONTENT_LENGTH = 1024 * 1024

    MONEY_QUANT = "0.01"
    MONEY_ROUNDING = ROUND_HALF_UP
    WEEK_START = 0

    # Backups to Google Drive (README). Without an id and secret, Settings says it is not set up.
    GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    # Where people open the app. Google sends the owner back to this address.
    PUBLIC_URL = (os.environ.get("PUBLIC_URL") or "http://localhost:5173").rstrip("/")
    # The hour of the nightly backup, 0 to 23 in shop time.
    BACKUP_HOUR = int(os.environ.get("BACKUP_HOUR") or 22)
    # A command, so development can run the pg_dump inside the database container.
    PG_DUMP = os.environ.get("PG_DUMP") or "pg_dump"

    # Printed at the top of invoices until the owner saves the shop details on the settings page.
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
    GOOGLE_CLIENT_ID = GOOGLE_CLIENT_SECRET = ""
    SQLALCHEMY_ENGINE_OPTIONS = {
        "connect_args": {"check_same_thread": False, "timeout": 30}
    }
