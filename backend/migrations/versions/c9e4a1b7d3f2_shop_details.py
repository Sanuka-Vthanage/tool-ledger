"""shop details that the owner can change

Revision ID: c9e4a1b7d3f2
Revises: b7d2f4a6c8e0
Create Date: 2026-12-30 17:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'c9e4a1b7d3f2'
down_revision = 'b7d2f4a6c8e0'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'shop_details',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=120), nullable=False),
        sa.Column('address', sa.String(length=500), nullable=True),
        sa.Column('phone', sa.String(length=60), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade():
    op.drop_table('shop_details')
