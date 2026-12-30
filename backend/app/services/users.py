from functools import cache

from werkzeug.security import check_password_hash, generate_password_hash

from app.extensions import db
from app.models.audit import AuditLog
from app.models.user import User
from app.services import sessions

MIN_PASSWORD = 8


class UserValidationError(ValueError):
    def __init__(self, errors):
        self.errors = errors
        super().__init__("; ".join(errors.values()))


def _password_error(password):
    if len(password or "") < MIN_PASSWORD:
        return f"Use at least {MIN_PASSWORD} characters."
    if len(password) > 128:
        return "Password is too long."
    return None


def _validate(*, username=None, full_name=None, role=None, password=None, check_password=False):
    errors = {}
    if username is not None:
        if not username:
            errors["username"] = "Enter a username."
        elif len(username) > 80:
            errors["username"] = "Username is too long."
        elif any(ch.isspace() for ch in username):
            errors["username"] = "Usernames cannot contain spaces."
    if not full_name:
        errors["full_name"] = "Enter a full name."
    elif len(full_name) > 120:
        errors["full_name"] = "Full name is too long."
    if role not in User.ROLES:
        errors["role"] = "Choose a role."
    if check_password:
        problem = _password_error(password)
        if problem:
            errors["password"] = problem
    if errors:
        raise UserValidationError(errors)


def _audit(action, user, created_by_id, reason, details=None):
    db.session.add(
        AuditLog(
            action=action,
            entity_type="user",
            entity_id=user.id,
            reason=reason,
            details=details,
            created_by_id=created_by_id,
        )
    )


def _get(user_id):
    user = db.session.get(User, int(user_id))
    if user is None:
        raise ValueError("user not found")
    return user


def setup_needed():
    return db.session.query(User.id).first() is None


@cache
def _no_ones_hash():
    return generate_password_hash("no one has this password")


def authenticate(username, password):
    """The user with this username and password, or None. A wrong username takes as long as a wrong password."""
    user = User.query.filter_by(username=username).first()
    matches = check_password_hash(user.password_hash if user else _no_ones_hash(), password)
    return user if user is not None and matches and user.active else None


def list_users():
    return User.query.order_by(User.active.desc(), User.full_name).all()


def create_user(*, username, full_name, role, password, created_by_id=None):
    """Create an account. created_by_id is None only for the first owner."""
    username = (username or "").strip()
    full_name = (full_name or "").strip()
    _validate(username=username, full_name=full_name, role=role, password=password, check_password=True)
    if User.query.filter(db.func.lower(User.username) == username.lower()).first():
        raise UserValidationError({"username": "That username is already taken."})
    user = User(username=username, full_name=full_name, role=role, active=True)
    user.set_password(password)
    db.session.add(user)
    db.session.flush()
    _audit("create_user", user, created_by_id or user.id, "Account created", f"username={username}, role={role}")
    db.session.commit()
    return user


def update_user(user_id, *, full_name, role, active, created_by_id):
    user = _get(user_id)
    full_name = (full_name or "").strip()
    _validate(full_name=full_name, role=role)
    active = bool(active)
    if user.role == User.ROLE_OWNER and user.active and (role != User.ROLE_OWNER or not active):
        owners = User.query.filter_by(role=User.ROLE_OWNER, active=True).with_for_update().all()
        if len(owners) <= 1:
            raise ValueError("This is the only active owner. Make someone else an owner first.")
    before = f"name={user.full_name}, role={user.role}, active={user.active}"
    user.full_name = full_name
    user.role = role
    user.active = active
    if not active:
        sessions.end_all_for_user(user.id)
    _audit(
        "update_user", user, created_by_id, "Account updated",
        f"{before} -> name={full_name}, role={role}, active={active}",
    )
    db.session.commit()
    return user


def rename_self(user, *, full_name):
    full_name = (full_name or "").strip()
    _validate(full_name=full_name, role=user.role)
    before = user.full_name
    user.full_name = full_name
    _audit("rename_self", user, user.id, "Name changed by the user", f"{before} -> {full_name}")
    db.session.commit()
    return user


def reset_password(user_id, *, password, created_by_id):
    user = _get(user_id)
    problem = _password_error(password)
    if problem:
        raise UserValidationError({"password": problem})
    user.set_password(password)
    sessions.end_all_for_user(user.id)
    _audit("reset_password", user, created_by_id, "Password reset")
    db.session.commit()
    return user


def change_own_password(user, *, current_password, new_password):
    if not user.check_password(current_password or ""):
        raise UserValidationError({"current_password": "That is not your current password."})
    problem = _password_error(new_password)
    if problem:
        raise UserValidationError({"new_password": problem})
    user.set_password(new_password)
    sessions.end_all_for_user(user.id)
    _audit("change_password", user, user.id, "Password changed by the user")
    db.session.commit()
    return user
