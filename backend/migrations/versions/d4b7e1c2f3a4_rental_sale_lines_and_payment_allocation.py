"""rental sale lines and payment allocation fields

Revision ID: d4b7e1c2f3a4
Revises: c2a9f7d4b1e0
Create Date: 2026-12-21 12:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'd4b7e1c2f3a4'
down_revision = 'c2a9f7d4b1e0'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'rental_sale_lines',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('rental_id', sa.Integer(), nullable=False),
        sa.Column('item_id', sa.Integer(), nullable=False),
        sa.Column('qty', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('line_total', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_by_id', sa.Integer(), nullable=False),
        sa.Column('voided', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('void_reason', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['created_by_id'], ['users.id']),
        sa.ForeignKeyConstraint(['item_id'], ['items.id']),
        sa.ForeignKeyConstraint(['rental_id'], ['rentals.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('rental_sale_lines', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_rental_sale_lines_item_id'), ['item_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_rental_sale_lines_rental_id'), ['rental_id'], unique=False)

    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.add_column(sa.Column('allocation_group_id', sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f('ix_payments_allocation_group_id'), ['allocation_group_id'], unique=False)
        batch_op.create_foreign_key('fk_payments_allocation_group_id', 'payments', ['allocation_group_id'], ['id'])


def downgrade():
    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.drop_constraint('fk_payments_allocation_group_id', type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_payments_allocation_group_id'))
        batch_op.drop_column('allocation_group_id')

    with op.batch_alter_table('rental_sale_lines', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_rental_sale_lines_rental_id'))
        batch_op.drop_index(batch_op.f('ix_rental_sale_lines_item_id'))
    op.drop_table('rental_sale_lines')
