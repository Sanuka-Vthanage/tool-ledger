"""The API for the browser tests, on a freshly emptied test database. Started by frontend/playwright.config.ts."""

import os

URL = "postgresql+psycopg2://test:test@localhost:55432/toolledger_test"
# Fixed on purpose: this script drops everything in the database it connects to.
os.environ["DATABASE_URL"] = URL
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["SHOP_NAME"] = "Test Hardware"
os.environ["SHOP_ADDRESS"] = "12 Main Street, Colombo"
os.environ["SHOP_PHONE"] = "011 234 5678"

from flask_migrate import upgrade  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402

app = create_app()

if __name__ == "__main__":
    with app.app_context():
        assert app.config["SQLALCHEMY_DATABASE_URI"] == URL
        with db.engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
        upgrade(directory=os.path.join(app.root_path, "..", "migrations"))
    app.run(port=5001, threaded=True)
