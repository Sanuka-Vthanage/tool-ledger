import os
from decimal import ROUND_HALF_UP


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me")
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        "postgresql+psycopg2://toolledger:toolledger@localhost:5432/toolledger",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}

    MONEY_QUANT = "0.01"
    MONEY_ROUNDING = ROUND_HALF_UP


class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "TEST_DATABASE_URL", "sqlite+pysqlite:///:memory:"
    )
    WTF_CSRF_ENABLED = False
    SECRET_KEY = "test-secret"
