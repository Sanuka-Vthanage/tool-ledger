"""Rentals, their returns, payments, deposits and sale items. Every change answers with the whole rental."""

from flask import Blueprint, abort, jsonify, request
from flask_login import current_user

from app.api import serializers
from app.api.parsing import PAYMENT_METHODS, Body, page_of
from app.api.records import find
from app.extensions import db
from app.models.customer import Customer
from app.models.item import Item
from app.models.rental import Rental
from app.models.rental_events import Payment, RentalReturn
from app.models.rental_sale_line import RentalSaleLine
from app.services.auth import roles_required
from app.services.deposits import apply_deposit, record_deposit, refund_deposit, settle_deposits
from app.services.rental_sale_lines import add_rental_sale_line, void_rental_sale_line
from app.services.rentals import (
    create_rental,
    get_rental_summary,
    record_activity,
    record_payment,
    record_return,
    refund_credit,
    void_payment,
    void_return,
)
from app.services.search import search_rentals

bp = Blueprint("rentals", __name__)

CONDITIONS = (RentalReturn.CONDITION_OK, RentalReturn.CONDITION_DAMAGED, RentalReturn.CONDITION_LOST)


def _answer(rental_id, status=200):
    db.session.expire_all()
    return jsonify(serializers.rental(db.session.get(Rental, rental_id), current_user)), status


def _return_lines(body, *, required):
    lines = []
    for row in body.rows("lines", required=required):
        lines.append(
            {
                "rental_item_id": row.integer("rental_item_id"),
                "qty": row.integer("quantity", minimum=1),
                "condition": row.choice("condition", CONDITIONS, default="ok"),
                # Left out, a lost item is charged at its sale price.
                "damage_charge": row.money("damage_charge"),
            }
        )
    return lines


@bp.get("/rentals")
@roles_required("rental_clerk")
def list_rentals():
    rows = [(row, None) for row in search_rentals(request.args.get("q"), limit=None)]
    status = request.args.get("status")
    if status:
        # The stored status can lag behind (a deposit was applied, a due date passed), so work it out.
        rows = [(row, get_rental_summary(row)) for row, _ in rows]
        if status == "overdue":
            rows = [(row, summary) for row, summary in rows if summary["overdue"]]
        elif status == "out":
            rows = [(row, summary) for row, summary in rows if summary["items_out"] > 0]
        else:
            rows = [(row, summary) for row, summary in rows if summary["status"] == status]
    return jsonify(page_of(rows, lambda pair: serializers.rental_summary(pair[0], current_user, pair[1])))


@bp.post("/rentals")
@roles_required("rental_clerk")
def create():
    body = Body()
    customer_id = body.record("customer_id", Customer)
    rented_out_at = body.when("rented_out_at")
    due_at = body.when("due_at")
    note = body.text("note", max_length=255)
    site_address = body.text("site_address", max_length=1000)
    deposit = body.money("deposit_amount")
    deposit_method = body.choice("deposit_method", PAYMENT_METHODS, default="cash")
    deposit_reference = body.reference("deposit_reference")
    taken_by = body.text("taken_by", max_length=120)
    items = [
        {"item_id": row.record("item_id", Item), "quantity": row.integer("quantity", minimum=1)}
        for row in body.rows("items", required=True)
    ]
    sale_lines = [
        {
            "item_id": row.record("item_id", Item),
            "quantity": row.integer("quantity", minimum=1),
            "unit_price": row.money("unit_price"),
        }
        for row in body.rows("sale_lines")
    ]
    if rented_out_at and due_at and due_at <= rented_out_at:
        body.fail("due_at", "The due date must be after the rental starts.")
    body.done()
    rental = create_rental(
        customer_id=customer_id,
        items=items,
        rented_out_at=rented_out_at,
        due_at=due_at,
        created_by_id=current_user.id,
        note=note,
        site_address=site_address,
        deposit_amount=deposit,
        deposit_method=deposit_method,
        deposit_reference=deposit_reference,
        taken_by=taken_by,
        sale_lines=sale_lines,
    )
    return _answer(rental.id, 201)


@bp.get("/rentals/<public_id>")
@roles_required("rental_clerk")
def detail(public_id):
    rental_id = find(Rental, public_id).id
    return _answer(rental_id)


@bp.post("/rentals/<public_id>/activity")
@roles_required("rental_clerk")
def activity(public_id):
    """A return and a payment in one step: both are saved, or neither."""
    rental = find(Rental, public_id)
    rental_id = rental.id
    body = Body()
    lines = _return_lines(body, required=False)
    returned_at = body.when("returned_at")
    pay_full = body.flag("pay_full")
    amount = None if pay_full else body.money("amount", default=0)
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    return_note = body.text("return_note", max_length=1000)
    payment_note = body.text("payment_note", max_length=1000)
    person = body.text("person", max_length=120)
    reference = body.reference()
    body.done()
    record_activity(
        rental,
        lines,
        returned_at,
        amount=amount,
        method=method,
        created_by_id=current_user.id,
        return_note=return_note,
        payment_note=payment_note,
        person=person,
        reference=reference,
    )
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/returns")
@roles_required("rental_clerk")
def add_return(public_id):
    rental = find(Rental, public_id)
    rental_id = rental.id
    body = Body()
    lines = _return_lines(body, required=True)
    returned_at = body.when("returned_at")
    note = body.text("note", max_length=1000)
    returned_by = body.text("returned_by", max_length=120)
    body.done()
    record_return(rental, lines, returned_at, created_by_id=current_user.id, note=note, returned_by=returned_by)
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/payments")
@roles_required("rental_clerk")
def add_payment(public_id):
    rental = find(Rental, public_id)
    rental_id = rental.id
    body = Body()
    amount = body.money("amount", required=True, positive=True)
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    note = body.text("note", max_length=1000)
    paid_by = body.paid_by()
    reference = body.reference()
    body.done()
    record_payment(
        rental, amount, method, created_by_id=current_user.id, note=note, paid_by=paid_by, reference=reference
    )
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/refund-credit")
@roles_required("rental_clerk")
def give_back_credit(public_id):
    """The whole credit left once every tool is back; the server knows the amount."""
    rental_id = find(Rental, public_id).id
    body = Body()
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    note = body.text("note", max_length=1000)
    paid_by = body.paid_by()
    reference = body.reference()
    body.done()
    refund_credit(
        rental_id=rental_id,
        method=method,
        created_by_id=current_user.id,
        paid_by=paid_by,
        reference=reference,
        note=note,
    )
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/sale-lines")
@roles_required("rental_clerk")
def add_sale_line(public_id):
    rental_id = find(Rental, public_id).id
    body = Body()
    item_id = body.record("item_id", Item)
    quantity = body.integer("quantity", minimum=1)
    unit_price = body.money("unit_price")
    body.done()
    add_rental_sale_line(
        rental_id=rental_id, item_id=item_id, qty=quantity, created_by_id=current_user.id, unit_price=unit_price
    )
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/deposits")
@roles_required("rental_clerk")
def add_deposit(public_id):
    rental_id = find(Rental, public_id).id
    body = Body()
    amount = body.money("amount", required=True, positive=True)
    method = body.choice("method", PAYMENT_METHODS, default="cash")
    note = body.text("note", max_length=1000)
    paid_by = body.paid_by()
    reference = body.reference()
    body.done()
    record_deposit(
        rental_id=rental_id,
        amount=amount,
        method=method,
        note=note,
        created_by_id=current_user.id,
        paid_by=paid_by,
        reference=reference,
    )
    return _answer(rental_id, 201)


@bp.post("/rentals/<public_id>/deposits/settle")
@roles_required("rental_clerk")
def settle(public_id):
    rental_id = find(Rental, public_id).id
    settle_deposits(rental_id=rental_id, created_by_id=current_user.id)
    return _answer(rental_id)


def _deposit(deposit_id):
    deposit = db.session.get(Payment, deposit_id)
    if deposit is None or deposit.kind != Payment.KIND_DEPOSIT_HELD:
        abort(404)
    if deposit.voided:
        raise ValueError("this deposit was voided")
    return deposit


@bp.post("/deposits/<int:deposit_id>/apply")
@roles_required("rental_clerk")
def apply(deposit_id):
    rental_id = _deposit(deposit_id).rental_id
    body = Body()
    amount = body.money("amount", required=True, positive=True)
    note = body.text("note", max_length=1000)
    applied_at = body.when("applied_at")
    body.done()
    apply_deposit(
        deposit_id=deposit_id, amount=amount, applied_at=applied_at, created_by_id=current_user.id, note=note
    )
    return _answer(rental_id)


@bp.post("/deposits/<int:deposit_id>/refund")
@roles_required("rental_clerk")
def refund(deposit_id):
    rental_id = _deposit(deposit_id).rental_id
    body = Body()
    reason = body.text("reason", max_length=1000, required=True)
    body.done()
    refund_deposit(deposit_id=deposit_id, reason=reason, created_by_id=current_user.id)
    return _answer(rental_id)


def _void_reason():
    body = Body()
    reason = body.text("reason", max_length=1000, required=True)
    body.done()
    return reason


@bp.post("/returns/<int:return_id>/void")
@roles_required()
def void_return_route(return_id):
    event = db.session.get(RentalReturn, return_id) or abort(404)
    rental_id = event.rental_id
    void_return(return_id, reason=_void_reason(), created_by_id=current_user.id)
    return _answer(rental_id)


@bp.post("/sale-lines/<int:line_id>/void")
@roles_required()
def void_sale_line_route(line_id):
    line = db.session.get(RentalSaleLine, line_id) or abort(404)
    rental_id = line.rental_id
    void_rental_sale_line(line_id=line_id, reason=_void_reason(), created_by_id=current_user.id)
    return _answer(rental_id)


@bp.post("/payments/<int:payment_id>/void")
@roles_required()
def void_payment_route(payment_id):
    """Voids a payment on a rental or on a sale. It answers with no body, as it may be either."""
    db.session.get(Payment, payment_id) or abort(404)
    void_payment(payment_id, reason=_void_reason(), created_by_id=current_user.id)
    return "", 204
