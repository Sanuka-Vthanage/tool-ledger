from datetime import datetime
from decimal import Decimal

from flask import Blueprint, abort, flash, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from app.models.rental_sale_line import RentalSaleLine
from app.services.auth import roles_required
from app.services.deposits import (
    apply_deposit,
    record_deposit,
    refund_deposit,
    remaining_amount,
    settle_deposits,
)
from app.services.rental_sale_lines import add_rental_sale_line, void_rental_sale_line
from app.services.rentals import (
    as_utc,
    create_rental,
    get_rental_summary,
    record_activity,
    record_payment,
    record_return,
    void_payment,
    void_return,
)
from app.services.search import search_rentals

bp = Blueprint("rentals", __name__)


def _parse_dt(value):
    if not value:
        return None
    return datetime.strptime(value, "%Y-%m-%dT%H:%M")


def _parse_lines(item_field, qty_field, price_field=None):
    ids = request.form.getlist(item_field)
    quantities = request.form.getlist(qty_field)
    prices = request.form.getlist(price_field) if price_field else []
    lines = []
    for index, (item_id, qty) in enumerate(zip(ids, quantities)):
        if item_id and qty:
            q = int(qty)
            if q > 0:
                line = {"item_id": int(item_id), "quantity": q}
                if price_field and index < len(prices) and prices[index]:
                    line["unit_price"] = Decimal(prices[index])
                lines.append(line)
    return lines


@bp.route("/")
@roles_required("rental_clerk")
def list_rentals():
    status = request.args.get("status")
    q = (request.args.get("q") or "").strip()
    rentals = search_rentals(q, limit=None)
    if status:
        rentals = [rental for rental in rentals if rental.status == status]
    rentals = rentals[:200]
    summaries = {rental.id: get_rental_summary(rental) for rental in rentals}
    return render_template(
        "rentals/list.html",
        rentals=rentals,
        summaries=summaries,
        status=status,
        q=q,
    )


@bp.route("/new", methods=["GET", "POST"])
@roles_required("rental_clerk")
def new_rental():
    customers = Customer.query.order_by(Customer.id).all()
    customers.sort(key=lambda c: (c.display_name.casefold(), c.id))
    items = Item.query.filter_by(active=True, can_rent=True).order_by(Item.name).all()
    sale_items = Item.query.filter_by(active=True, can_sell=True).order_by(Item.name).all()
    selected_customer_id = request.args.get("customer_id", type=int)
    selected_customer = db.session.get(Customer, selected_customer_id) if selected_customer_id else None
    if request.method == "POST":
        try:
            rental = create_rental(
                customer_id=int(request.form["customer_id"]),
                items=_parse_lines("item_id", "quantity"),
                rented_out_at=_parse_dt(request.form.get("rented_out_at")),
                due_at=_parse_dt(request.form.get("due_at")),
                created_by_id=current_user.id,
                note=(request.form.get("note") or "").strip() or None,
                site_address=(request.form.get("site_address") or "").strip() or None,
                deposit_amount=request.form.get("deposit_amount") or None,
                deposit_method=request.form.get("deposit_method") or "cash",
                sale_lines=_parse_lines("sale_item_id", "sale_quantity", "sale_unit_price"),
            )
            flash(f"Rental #{rental.id} created (Active).", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
            selected_customer_id = request.form.get("customer_id", type=int)
            selected_customer = db.session.get(Customer, selected_customer_id) if selected_customer_id else None
    return render_template(
        "rentals/new.html",
        customers=customers,
        items=items,
        sale_items=sale_items,
        selected_customer_id=selected_customer_id,
        selected_customer=selected_customer,
        customer_sites={str(c.id): c.site_address or "" for c in customers},
        default_deposit=0,
    )


@bp.route("/<int:rental_id>")
@roles_required("rental_clerk")
def detail(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    summary = get_rental_summary(rental)
    events = [
        {"kind": "return", "at": event.returned_at, "obj": event}
        for event in rental.returns
    ]
    events.extend(
        {"kind": "payment", "at": payment.paid_at, "obj": payment}
        for payment in rental.payments
    )
    events.extend(
        {"kind": "sale_line", "at": line.created_at, "obj": line}
        for line in rental.sale_lines
    )
    events.sort(key=lambda item: as_utc(item["at"]) or datetime.min, reverse=True)
    deposits = [payment for payment in rental.payments if payment.kind == Payment.KIND_DEPOSIT_HELD]
    sale_items = Item.query.filter_by(active=True, can_sell=True).order_by(Item.name).all()
    return render_template(
        "rentals/detail.html",
        rental=rental,
        summary=summary,
        events=events,
        deposits=deposits,
        sale_items=sale_items,
        deposit_remaining={deposit.id: remaining_amount(deposit.id) for deposit in deposits},
    )


@bp.route("/<int:rental_id>/sale-lines", methods=["POST"])
@roles_required("rental_clerk")
def add_sale_line_route(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    try:
        add_rental_sale_line(
            rental_id=rental.id,
            item_id=int(request.form["item_id"]),
            qty=int(request.form.get("qty") or "1"),
            created_by_id=current_user.id,
            unit_price=request.form.get("unit_price") or None,
        )
        flash("Sale item added.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=rental.id))


@bp.route("/sale-lines/<int:line_id>/void", methods=["GET", "POST"])
@roles_required()
def void_sale_line_route(line_id):
    line = db.session.get(RentalSaleLine, line_id) or abort(404)
    if request.method == "POST":
        try:
            void_rental_sale_line(
                line_id=line.id,
                reason=request.form.get("reason") or "",
                created_by_id=current_user.id,
            )
            flash("Sale line voided.", "success")
            return redirect(url_for("rentals.detail", rental_id=line.rental_id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template(
        "rentals/void.html",
        title="Void sale item",
        entity="sale item",
        obj=line,
        back_url=url_for("rentals.detail", rental_id=line.rental_id),
    )

@bp.route("/<int:rental_id>/record", methods=["GET", "POST"])
@roles_required("rental_clerk")
def record_activity_route(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    summary = get_rental_summary(rental)
    if request.method == "POST":
        try:
            rental_item_ids = request.form.getlist("rental_item_id")
            quantities = request.form.getlist("qty")
            conditions = request.form.getlist("condition")
            damages = request.form.getlist("damage_charge")
            lines = []
            for rental_item_id, qty, condition, damage in zip(
                rental_item_ids, quantities, conditions, damages
            ):
                if rental_item_id and qty and int(qty) > 0:
                    lines.append(
                        {
                            "rental_item_id": int(rental_item_id),
                            "qty": int(qty),
                            "condition": condition,
                            "damage_charge": Decimal(damage or "0"),
                        }
                    )

            pay_full = request.form.get("pay_full") == "1"
            amount = None if pay_full else Decimal(request.form.get("payment_amount") or "0")
            record_activity(
                rental,
                lines,
                _parse_dt(request.form.get("returned_at")),
                amount=amount,
                method=request.form.get("payment_method") or "cash",
                created_by_id=current_user.id,
                return_note=(request.form.get("return_note") or "").strip() or None,
                payment_note=(request.form.get("payment_note") or "").strip() or None,
            )
            flash("Rental return and payment recorded.", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")

    return render_template(
        "rentals/record.html",
        rental=rental,
        summary=summary,
        active_returns=[event for event in rental.returns if not event.voided],
        active_payments=[payment for payment in rental.payments if not payment.voided],
    )


@bp.route("/<int:rental_id>/return", methods=["GET", "POST"])
@roles_required("rental_clerk")
def return_rental_route(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    summary = get_rental_summary(rental)
    if request.method == "POST":
        try:
            rental_item_ids = request.form.getlist("rental_item_id")
            quantities = request.form.getlist("qty")
            conditions = request.form.getlist("condition")
            damages = request.form.getlist("damage_charge")
            lines = []
            for rental_item_id, qty, condition, damage in zip(
                rental_item_ids, quantities, conditions, damages
            ):
                if rental_item_id and qty and int(qty) > 0:
                    lines.append(
                        {
                            "rental_item_id": int(rental_item_id),
                            "qty": int(qty),
                            "condition": condition,
                            "damage_charge": Decimal(damage or "0"),
                        }
                    )
            record_return(
                rental,
                lines,
                _parse_dt(request.form.get("returned_at")),
                created_by_id=current_user.id,
                note=(request.form.get("note") or "").strip() or None,
            )
            flash("Return recorded.", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("rentals/return.html", rental=rental, summary=summary)


@bp.route("/<int:rental_id>/pay", methods=["GET", "POST"])
@roles_required("rental_clerk")
def pay_rental(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    summary = get_rental_summary(rental)
    if request.method == "POST":
        try:
            record_payment(
                rental,
                Decimal(request.form.get("amount") or "0"),
                request.form.get("method") or "cash",
                created_by_id=current_user.id,
                note=(request.form.get("note") or "").strip() or None,
            )
            flash("Payment recorded.", "success")
            return redirect(url_for("rentals.detail", rental_id=rental.id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template("rentals/pay.html", rental=rental, summary=summary)


@bp.route("/<int:rental_id>/deposits", methods=["POST"])
@roles_required("rental_clerk")
def record_deposit_route(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    try:
        record_deposit(
            rental_id=rental.id,
            amount=Decimal(request.form.get("amount") or "0"),
            method=request.form.get("method") or "cash",
            paid_at=_parse_dt(request.form.get("paid_at")),
            note=(request.form.get("note") or "").strip() or None,
            created_by_id=current_user.id,
        )
        flash("Deposit held.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=rental.id))


@bp.route("/deposits/<int:deposit_id>/apply", methods=["POST"])
@roles_required("rental_clerk")
def apply_deposit_route(deposit_id):
    deposit = db.session.get(Payment, deposit_id) or abort(404)
    if deposit.kind != Payment.KIND_DEPOSIT_HELD:
        abort(404)
    try:
        apply_deposit(
            deposit_id=deposit.id,
            amount=Decimal(request.form.get("amount") or "0"),
            applied_at=_parse_dt(request.form.get("applied_at")),
            created_by_id=current_user.id,
            note=(request.form.get("note") or "").strip() or None,
        )
        flash("Deposit applied to rental.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=deposit.rental_id))


@bp.route("/deposits/<int:deposit_id>/refund", methods=["POST"])
@roles_required("rental_clerk")
def refund_deposit_route(deposit_id):
    deposit = db.session.get(Payment, deposit_id) or abort(404)
    if deposit.kind != Payment.KIND_DEPOSIT_HELD:
        abort(404)
    try:
        refund_deposit(
            deposit_id=deposit.id,
            reason=request.form.get("reason") or "",
            created_by_id=current_user.id,
            refunded_at=_parse_dt(request.form.get("refunded_at")),
        )
        flash("Deposit refunded.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=deposit.rental_id))


@bp.route("/<int:rental_id>/deposits/settle", methods=["POST"])
@roles_required("rental_clerk")
def settle_deposits_route(rental_id):
    rental = db.session.get(Rental, rental_id) or abort(404)
    try:
        settle_deposits(rental_id=rental.id, created_by_id=current_user.id)
        flash("Deposits settled.", "success")
    except Exception as e:
        db.session.rollback()
        flash(str(e), "danger")
    return redirect(url_for("rentals.detail", rental_id=rental.id))


@bp.route("/returns/<int:return_id>/void", methods=["GET", "POST"])
@roles_required()
def void_return_route(return_id):
    event = db.session.get(RentalReturn, return_id) or abort(404)
    if request.method == "POST":
        try:
            void_return(
                return_id,
                reason=request.form.get("reason") or "",
                created_by_id=current_user.id,
            )
            flash("Return voided.", "success")
            return redirect(url_for("rentals.detail", rental_id=event.rental_id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template(
        "rentals/void.html",
        title="Void return",
        entity="return",
        obj=event,
        back_url=url_for("rentals.detail", rental_id=event.rental_id),
    )


@bp.route("/payments/<int:payment_id>/void", methods=["GET", "POST"])
@roles_required()
def void_payment_route(payment_id):
    payment = db.session.get(Payment, payment_id) or abort(404)
    if request.method == "POST":
        try:
            void_payment(
                payment_id,
                reason=request.form.get("reason") or "",
                created_by_id=current_user.id,
            )
            flash("Payment voided.", "success")
            return redirect(url_for("rentals.detail", rental_id=payment.rental_id))
        except Exception as e:
            db.session.rollback()
            flash(str(e), "danger")
    return render_template(
        "rentals/void.html",
        title="Void payment",
        entity="payment",
        obj=payment,
        back_url=url_for("rentals.detail", rental_id=payment.rental_id),
    )

