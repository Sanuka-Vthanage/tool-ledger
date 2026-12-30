from datetime import datetime, timezone
from time import sleep
from zoneinfo import ZoneInfo

from sqlalchemy.exc import IntegrityError, OperationalError

from app.extensions import db
from app.models.invoice import InvoiceCounter

COLOMBO = ZoneInfo("Asia/Colombo")
PREFIXES = {"S": "sales", "R": "rental"}


def as_utc(value):
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def colombo_date(now=None):
    value = as_utc(now) or datetime.now(timezone.utc)
    return value.astimezone(COLOMBO).date()


def _format_invoice(prefix, year, value):
    return f"{prefix}-{year}-{int(value):04d}"


def next_invoice_no(prefix, *, year=None):
    prefix = (prefix or "").upper()
    if prefix not in PREFIXES:
        raise ValueError("invoice prefix must be S or R")
    if year is None:
        year = colombo_date().year

    counter = (
        db.session.query(InvoiceCounter)
        .filter_by(prefix=prefix, year=int(year))
        .with_for_update()
        .first()
    )
    if counter is None:
        try:
            with db.session.begin_nested():
                db.session.add(InvoiceCounter(prefix=prefix, year=int(year), last_value=0))
        except IntegrityError:
            pass
        counter = (
            db.session.query(InvoiceCounter)
            .filter_by(prefix=prefix, year=int(year))
            .with_for_update()
            .first()
        )
    if counter is None:
        raise RuntimeError("could not create invoice counter")

    counter.last_value = (counter.last_value or 0) + 1
    db.session.flush()
    return _format_invoice(prefix, year, counter.last_value)


def create_with_invoice(fn, prefix, *, attempts=5):
    for attempt in range(attempts):
        try:
            return fn(next_invoice_no(prefix))
        except IntegrityError:
            db.session.rollback()
            if attempt == attempts - 1:
                raise
            sleep(0.01 * (attempt + 1))
        except OperationalError as error:
            if "locked" not in str(error).lower() or attempt == attempts - 1:
                raise
            db.session.rollback()
            sleep(0.05 * (attempt + 1))
    raise RuntimeError("could not generate invoice number")


def backfill_invoice_no(model, prefix, *, year_column=None):
    rows = model.query.order_by(model.id).all()
    for row in rows:
        if row.invoice_no:
            continue
        year = year_column(row) if year_column else colombo_date(
            getattr(row, "created_at", None) or getattr(row, "rented_out_at", None)
        ).year
        row.invoice_no = next_invoice_no(prefix, year=year)
    db.session.flush()
