"""Finds records by the public id used in addresses."""

from flask import abort


def by_public_id(model, public_id):
    if not isinstance(public_id, str) or not (public_id.isascii() and public_id.isalnum()):
        return None
    return model.query.filter_by(public_id=public_id).first()


def find(model, public_id):
    return by_public_id(model, public_id) or abort(404)
