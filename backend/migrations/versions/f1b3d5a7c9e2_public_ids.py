"""random public ids for customers, items, sales and rentals

Revision ID: f1b3d5a7c9e2
Revises: e6a1c9b2d7f5
Create Date: 2026-12-30 15:00:00.000000

"""
import secrets
import string

from alembic import op
import sqlalchemy as sa


revision = 'f1b3d5a7c9e2'
down_revision = 'e6a1c9b2d7f5'
branch_labels = None
depends_on = None

TABLES = ('customers', 'items', 'sales', 'rentals')
ALPHABET = string.ascii_letters + string.digits


def upgrade():
    connection = op.get_bind()
    for name in TABLES:
        with op.batch_alter_table(name, schema=None) as batch_op:
            batch_op.add_column(sa.Column('public_id', sa.String(length=16), nullable=True))
        table = sa.table(name, sa.column('id', sa.Integer), sa.column('public_id', sa.String))
        for (row_id,) in connection.execute(sa.select(table.c.id)).all():
            value = ''.join(secrets.choice(ALPHABET) for _ in range(16))
            connection.execute(table.update().where(table.c.id == row_id).values(public_id=value))
        with op.batch_alter_table(name, schema=None) as batch_op:
            batch_op.alter_column('public_id', existing_type=sa.String(length=16), nullable=False)
            batch_op.create_index(batch_op.f(f'ix_{name}_public_id'), ['public_id'], unique=True)


def downgrade():
    for name in reversed(TABLES):
        with op.batch_alter_table(name, schema=None) as batch_op:
            batch_op.drop_index(batch_op.f(f'ix_{name}_public_id'))
            batch_op.drop_column('public_id')
