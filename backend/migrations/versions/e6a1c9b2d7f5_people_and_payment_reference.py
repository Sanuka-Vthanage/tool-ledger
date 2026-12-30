"""who took, returned and paid, and a payment reference

Revision ID: e6a1c9b2d7f5
Revises: d4b7e1c2f3a4
Create Date: 2026-12-30 12:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'e6a1c9b2d7f5'
down_revision = 'd4b7e1c2f3a4'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.add_column(sa.Column('taken_by', sa.String(length=120), nullable=True))
    with op.batch_alter_table('rental_returns', schema=None) as batch_op:
        batch_op.add_column(sa.Column('returned_by', sa.String(length=120), nullable=True))
    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.add_column(sa.Column('paid_by', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('reference', sa.String(length=100), nullable=True))


def downgrade():
    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.drop_column('reference')
        batch_op.drop_column('paid_by')
    with op.batch_alter_table('rental_returns', schema=None) as batch_op:
        batch_op.drop_column('returned_by')
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.drop_column('taken_by')
