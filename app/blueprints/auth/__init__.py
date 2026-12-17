from flask import Blueprint, flash, redirect, render_template, request, url_for
from flask_login import current_user, login_user, logout_user

from app.extensions import db
from app.models.user import User

bp = Blueprint("auth", __name__)


@bp.route("/login", methods=["GET", "POST"])
def login():
    if current_user.is_authenticated:
        return redirect(url_for("index"))
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        user = User.query.filter_by(username=username).first()
        if user and user.active and user.check_password(password):
            login_user(user)
            next_url = request.args.get("next")
            return redirect(next_url or url_for("index"))
        flash("Invalid username or password.", "danger")
    return render_template("auth/login.html")


@bp.route("/logout")
def logout():
    logout_user()
    return redirect(url_for("auth.login"))


@bp.route("/setup", methods=["GET", "POST"])
def setup():
    """One-time owner creation for fresh installs."""
    if User.query.count() > 0:
        return redirect(url_for("auth.login"))
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        full_name = (request.form.get("full_name") or "").strip()
        password = request.form.get("password") or ""
        if not username or not full_name or len(password) < 6:
            flash("All fields required; password must be at least 6 characters.", "danger")
            return render_template("auth/setup.html")
        user = User(username=username, full_name=full_name, role=User.ROLE_OWNER, active=True)
        user.set_password(password)
        db.session.add(user)
        db.session.commit()
        flash("Owner account created. Please log in.", "success")
        return redirect(url_for("auth.login"))
    return render_template("auth/setup.html")
