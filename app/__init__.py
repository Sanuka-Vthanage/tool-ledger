from dotenv import load_dotenv
from flask import Flask, render_template

from app.extensions import db, login_manager, migrate


def create_app(config_class="config.Config"):
    load_dotenv()
    app = Flask(__name__)
    app.config.from_object(config_class)

    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)

    from app.models import user  # noqa: F401

    @login_manager.user_loader
    def load_user(user_id):
        from app.models.user import User

        return db.session.get(User, int(user_id))

    from app.blueprints.auth import bp as auth_bp
    from app.blueprints.inventory import bp as inventory_bp
    from app.blueprints.customers import bp as customers_bp
    from app.blueprints.sales import bp as sales_bp
    from app.blueprints.rentals import bp as rentals_bp
    from app.blueprints.reports import bp as reports_bp

    app.register_blueprint(auth_bp)
    app.register_blueprint(inventory_bp, url_prefix="/inventory")
    app.register_blueprint(customers_bp, url_prefix="/customers")
    app.register_blueprint(sales_bp, url_prefix="/sales")
    app.register_blueprint(rentals_bp, url_prefix="/rentals")
    app.register_blueprint(reports_bp, url_prefix="/reports")

    @app.route("/")
    def index():
        from flask import redirect, url_for
        from flask_login import current_user

        if current_user.is_authenticated:
            return redirect(url_for("inventory.list_items"))
        return redirect(url_for("auth.login"))

    @app.errorhandler(404)
    def page_not_found(error):
        return render_template("404.html"), 404

    @app.errorhandler(500)
    def internal_server_error(error):
        return render_template("500.html"), 500

    @app.context_processor
    def inject_overdue_count():
        from flask_login import current_user

        if not current_user.is_authenticated:
            return {"overdue_count": 0}
        from app.services.rentals import get_overdue_rentals

        return {"overdue_count": len(get_overdue_rentals())}

    return app
