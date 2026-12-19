"""add invoice numbers, income payment kinds and payment backfill

Revision ID: 8f4c2d9a1e77
Revises: 711df48fe4fe
Create Date: 2026-12-19 12:00:00.000000

"""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa


revision = '8f4c2d9a1e77'
down_revision = '711df48fe4fe'
branch_labels = None
depends_on = None

COLOMBO = ZoneInfo('Asia/Colombo')
NOW = datetime.now(timezone.utc)


def _as_utc(value):
    if value is None:
        return NOW
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _backfill_invoices(bind):
    counters = {}
    for prefix, table in (('S', 'sales'), ('R', 'rentals')):
        rows = bind.execute(
            sa.text(f"SELECT id, created_at FROM {table} ORDER BY id")
        ).fetchall()
        for row in rows:
            year = _as_utc(row.created_at).astimezone(COLOMBO).year
            key = (prefix, year)
            counters[key] = counters.get(key, 0) + 1
            bind.execute(
                sa.text(f"UPDATE {table} SET invoice_no = :invoice_no WHERE id = :id"),
                {'invoice_no': f'{prefix}-{year}-{counters[key]:04d}', 'id': row.id},
            )

    for (prefix, year), value in counters.items():
        bind.execute(
            sa.text(
                "INSERT INTO invoice_counters (prefix, year, last_value, created_at, updated_at) "
                "VALUES (:prefix, :year, :last_value, :created_at, :updated_at)"
            ),
            {
                'prefix': prefix,
                'year': year,
                'last_value': value,
                'created_at': NOW,
                'updated_at': NOW,
            },
        )


def _next_payment_id(bind):
    max_id = int(
        bind.execute(sa.text("SELECT COALESCE(MAX(id), 0) FROM payments")).scalar_one()
    )
    if bind.dialect.name == 'postgresql':
        bind.execute(
            sa.text(
                "SELECT setval(pg_get_serial_sequence('payments', 'id'), "
                ":max_id, :has_rows)"
            ),
            {'max_id': max(1, max_id), 'has_rows': max_id > 0},
        )
    return max_id + 1


def _backfill_payments(bind):
    bind.execute(
        sa.text(
            "UPDATE payments SET kind = 'payment', "
            "department = CASE WHEN sale_id IS NOT NULL THEN 'sales' ELSE 'rental' END"
        )
    )
    sales = bind.execute(
        sa.text(
            "SELECT s.id, s.total, s.payment_method, s.paid_at, s.created_at, s.created_by_id "
            "FROM sales s WHERE s.status = 'completed' "
            "AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.sale_id = s.id)"
        )
    ).fetchall()
    for sale in sales:
        immediate = (sale.payment_method or 'cash').lower() != 'credit'
        amount = sale.total if immediate else 0
        bind.execute(
            sa.text(
                "INSERT INTO payments "
                "(id, rental_id, sale_id, amount, method, department, kind, paid_at, note, "
                "created_by_id, voided, source_payment_id, created_at) "
                "VALUES (:id, NULL, :sale_id, :amount, :method, 'sales', 'payment', :paid_at, "
                ":note, :created_by_id, :voided, NULL, :created_at)"
            ),
            {
                'id': _next_payment_id(bind),
                'sale_id': sale.id,
                'amount': amount,
                'method': sale.payment_method or 'cash',
                'paid_at': _as_utc(sale.paid_at or sale.created_at),
                'note': 'Sale payment' if immediate else 'Credit sale',
                'created_by_id': sale.created_by_id,
                'voided': False,
                'created_at': NOW,
            },
        )


def upgrade():
    bind = op.get_bind()
    op.create_table(
        'invoice_counters',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('prefix', sa.String(length=4), nullable=False),
        sa.Column('year', sa.Integer(), nullable=False),
        sa.Column('last_value', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('prefix', 'year', name='uq_invoice_counters_prefix_year'),
    )

    with op.batch_alter_table('sales', schema=None) as batch_op:
        batch_op.add_column(sa.Column('invoice_no', sa.String(length=16), nullable=True))
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.add_column(sa.Column('invoice_no', sa.String(length=16), nullable=True))
    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.add_column(sa.Column('department', sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column('kind', sa.String(length=30), nullable=False, server_default='payment'))
        batch_op.add_column(sa.Column('source_payment_id', sa.Integer(), nullable=True))
        batch_op.create_index('ix_payments_department', ['department'], unique=False)
        batch_op.create_index('ix_payments_source_payment_id', ['source_payment_id'], unique=False)
        batch_op.create_foreign_key('fk_payments_source_payment_id', 'payments', ['source_payment_id'], ['id'])

    _backfill_invoices(bind)
    _backfill_payments(bind)

    with op.batch_alter_table('sales', schema=None) as batch_op:
        batch_op.alter_column('invoice_no', existing_type=sa.String(length=16), nullable=False)
        batch_op.create_index('ix_sales_invoice_no', ['invoice_no'], unique=True)
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.alter_column('invoice_no', existing_type=sa.String(length=16), nullable=False)
        batch_op.create_index('ix_rentals_invoice_no', ['invoice_no'], unique=True)


def downgrade():
    with op.batch_alter_table('rentals', schema=None) as batch_op:
        batch_op.drop_index('ix_rentals_invoice_no')
        batch_op.drop_column('invoice_no')
    with op.batch_alter_table('sales', schema=None) as batch_op:
        batch_op.drop_index('ix_sales_invoice_no')
        batch_op.drop_column('invoice_no')
    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.drop_constraint('fk_payments_source_payment_id', type_='foreignkey')
        batch_op.drop_index('ix_payments_source_payment_id')
        batch_op.drop_index('ix_payments_department')
        batch_op.drop_column('source_payment_id')
        batch_op.drop_column('kind')
        batch_op.drop_column('department')
    op.drop_table('invoice_counters')
