"""extend customer fields and rental site address

Revision ID: c2a9f7d4b1e0
Revises: 8f4c2d9a1e77
Create Date: 2026-12-20 12:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'c2a9f7d4b1e0'
down_revision = '8f4c2d9a1e77'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('customers', schema=None) as batch_op:
        batch_op.add_column(sa.Column('title', sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column('address', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('whatsapp', sa.String(length=40), nullable=True))
        batch_op.add_column(sa.Column('company_name', sa.String(length=160), nullable=True))
        batch_op.add_column(sa.Column('company_address', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('site_address', sa.Text(), nullable=True))
        batch_op.alter_column('name', existing_type=sa.String(length=120), nullable=True)

    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.add_column(sa.Column('site_address', sa.Text(), nullable=True))


def downgrade():
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.drop_column('site_address')

    with op.batch_alter_table('customers', schema=None) as batch_op:
        batch_op.alter_column('name', existing_type=sa.String(length=120), nullable=False)
        batch_op.drop_column('site_address')
        batch_op.drop_column('company_address')
        batch_op.drop_column('company_name')
        batch_op.drop_column('whatsapp')
        batch_op.drop_column('address')
        batch_op.drop_column('title')
