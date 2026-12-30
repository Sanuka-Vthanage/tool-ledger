"""Reads JSON request bodies. Problems are collected per field, then raised together by done()."""

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from flask import request

from app.api.records import by_public_id
from app.services.invoices import COLOMBO

MAX_MONEY = Decimal("9999999999.99")
MAX_INT = 1_000_000
MAX_ID = 2**31 - 1
PAYMENT_METHODS = ("cash", "card", "bank")
SALE_METHODS = PAYMENT_METHODS + ("credit",)


class InputError(ValueError):
    def __init__(self, errors):
        self.errors = errors
        super().__init__(next(iter(errors.values())))


class Body:
    def __init__(self, data=None, prefix="", errors=None):
        if data is None:
            data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise InputError({"body": "The request could not be read."})
        self.data = data
        self.prefix = prefix
        self.errors = {} if errors is None else errors

    def fail(self, field, message):
        self.errors.setdefault(f"{self.prefix}{field}", message)

    def done(self):
        if self.errors:
            raise InputError(self.errors)

    def text(self, field, *, max_length=None, required=False):
        value = self.data.get(field)
        if value is not None and not isinstance(value, str):
            self.fail(field, "This must be text.")
            return None
        value = (value or "").strip()
        if "\x00" in value:
            self.fail(field, "This contains a character that cannot be saved.")
            return None
        if not value:
            if required:
                self.fail(field, "This is required.")
            return None
        if max_length and len(value) > max_length:
            self.fail(field, f"Use at most {max_length} characters.")
        return value

    def paid_by(self):
        return self.text("paid_by", max_length=120)

    def reference(self, field="reference"):
        return self.text(field, max_length=100)

    def secret(self, field):
        value = self.data.get(field)
        return value if isinstance(value, str) else ""

    def flag(self, field, default=False):
        value = self.data.get(field, default)
        if not isinstance(value, bool):
            self.fail(field, "This must be true or false.")
            return default
        return value

    def integer(self, field, *, minimum=None, required=True, default=None):
        value = self.data.get(field)
        if value is None or value == "":
            if required:
                self.fail(field, "This is required.")
            return default
        if isinstance(value, bool) or not isinstance(value, (int, str)):
            self.fail(field, "Enter a whole number.")
            return default
        try:
            number = int(value)
        except ValueError:
            self.fail(field, "Enter a whole number.")
            return default
        if minimum is not None and number < minimum:
            self.fail(field, f"Enter {minimum} or more.")
        elif abs(number) > (MAX_ID if field.endswith("_id") else MAX_INT):
            self.fail(field, "That number is too large.")
        return number

    def record(self, field, model, *, required=True):
        """The internal id of the record whose public id was sent."""
        value = self.data.get(field)
        if value is None or value == "":
            if required:
                self.fail(field, "This is required.")
            return None
        row = by_public_id(model, value)
        if row is None:
            self.fail(field, f"{model.__name__} not found.")
            return None
        return row.id

    def money(self, field, *, required=False, default=None, positive=False):
        value = self.data.get(field)
        if value is None or value == "":
            if required:
                self.fail(field, "Enter an amount.")
            return default
        if isinstance(value, bool) or not isinstance(value, (int, str)):
            self.fail(field, "Enter an amount, for example 1500.00.")
            return default
        try:
            amount = Decimal(str(value).strip())
        except InvalidOperation:
            self.fail(field, "Enter an amount, for example 1500.00.")
            return default
        if not amount.is_finite():
            self.fail(field, "Enter an amount, for example 1500.00.")
            return default
        if amount < 0 or (positive and amount == 0):
            self.fail(field, "Enter an amount above zero." if positive else "The amount cannot be negative.")
            return default
        if amount > MAX_MONEY:
            self.fail(field, "That amount is too large.")
            return default
        if amount != amount.quantize(Decimal("0.01")):
            self.fail(field, "Use at most two decimal places.")
            return default
        return amount.quantize(Decimal("0.01"))

    def when(self, field):
        """An ISO 8601 time as UTC. A time without an offset is taken as shop time (Asia/Colombo)."""
        value = self.data.get(field)
        if value is None or value == "":
            return None
        try:
            parsed = datetime.fromisoformat(value)
        except (TypeError, ValueError):
            self.fail(field, "Enter a valid date and time.")
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=COLOMBO)
        try:
            return parsed.astimezone(timezone.utc)
        except OverflowError:
            self.fail(field, "Enter a valid date and time.")
            return None

    def choice(self, field, options, *, default=None):
        value = self.data.get(field)
        if value is None or value == "":
            if default is None:
                self.fail(field, "Choose an option.")
            return default
        if value not in options:
            self.fail(field, "Choose one of: " + ", ".join(options) + ".")
            return default
        return value

    def rows(self, field, *, required=False):
        """A list of objects, each read with its own Body whose errors land on `field.index.name`."""
        value = self.data.get(field) or []
        if not isinstance(value, list) or not all(isinstance(row, dict) for row in value):
            self.fail(field, "This must be a list.")
            return []
        if required and not value:
            self.fail(field, "Add at least one item.")
        if len(value) > 200:
            self.fail(field, "Use at most 200 lines.")
            return []
        return [Body(row, f"{self.prefix}{field}.{index}.", self.errors) for index, row in enumerate(value)]


def paging():
    """(page, page_size) from the query string, kept within limits."""
    page = min(MAX_INT, max(1, request.args.get("page", 1, type=int)))
    size = min(100, max(1, request.args.get("page_size", 25, type=int)))
    return page, size


def page_of(rows, serialize):
    page, size = paging()
    start = (page - 1) * size
    return {
        "items": [serialize(row) for row in rows[start : start + size]],
        "total": len(rows),
        "page": page,
        "page_size": size,
    }
