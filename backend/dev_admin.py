"""Creates the owner account `admin` on the local database, or resets its password: `make admin`.

Safe to run at any time. Every other account and all records stay as they are.
"""

import sys

from dotenv import find_dotenv, load_dotenv

load_dotenv(find_dotenv())

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402
from app.models.session import LoginAttempt  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.users import create_user, reset_password, update_user  # noqa: E402

USERNAME = "admin"
PASSWORD = "admin@1234"  # In a public repository, so only ever used on a database on this PC; see is_local().


def is_local(app):
    return not app.config["PRODUCTION"] and db.engine.url.host in ("localhost", "127.0.0.1")


def ensure_admin():
    user = User.query.filter(db.func.lower(User.username) == USERNAME).first()
    if user is None:
        owner = User.query.filter_by(role=User.ROLE_OWNER, active=True).order_by(User.id).first()
        user = create_user(
            username=USERNAME, full_name="Admin", role=User.ROLE_OWNER, password=PASSWORD,
            created_by_id=owner.id if owner else None,
        )
    else:
        update_user(user.id, full_name=user.full_name, role=User.ROLE_OWNER, active=True, created_by_id=user.id)
        reset_password(user.id, password=PASSWORD, created_by_id=user.id)
    # Earlier wrong passwords must not keep the new one blocked.
    LoginAttempt.query.delete()
    db.session.commit()
    return user


if __name__ == "__main__":
    app = create_app()
    with app.app_context():
        if not is_local(app):
            sys.exit("The admin account with a known password is only for the development database on this PC.")
        print(f"Sign in with username: {ensure_admin().username}  password: {PASSWORD}")
