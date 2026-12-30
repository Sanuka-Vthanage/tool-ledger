"""a low stock level for each item

Revision ID: b7d2f4a6c8e0
Revises: a4c8e2f6b0d1
Create Date: 2026-12-30 16:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'b7d2f4a6c8e0'
down_revision = 'a4c8e2f6b0d1'
branch_labels = None
depends_on = None


def upgrade():
    # Items there already get 5, the level the dashboard used for all of them.
    with op.batch_alter_table('items', schema=None) as batch_op:
        batch_op.add_column(sa.Column('low_stock_level', sa.Integer(), nullable=False, server_default='5'))


def downgrade():
    with op.batch_alter_table('items', schema=None) as batch_op:
        batch_op.drop_column('low_stock_level')
