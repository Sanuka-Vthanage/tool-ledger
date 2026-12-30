"""the linked Google Drive and the backups sent to it

Revision ID: d1f5b9c3e7a4
Revises: c9e4a1b7d3f2
Create Date: 2026-12-30 20:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'd1f5b9c3e7a4'
down_revision = 'c9e4a1b7d3f2'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'backup_link',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('refresh_token', sa.Text(), nullable=False),
        sa.Column('account_email', sa.String(length=320), nullable=True),
        sa.Column('folder_id', sa.String(length=200), nullable=False),
        sa.Column('needs_reconnect', sa.Boolean(), nullable=False),
        sa.Column('connected_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_table(
        'backup_runs',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('trigger', sa.String(length=20), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('file_id', sa.String(length=200), nullable=True),
        sa.Column('file_name', sa.String(length=120), nullable=True),
        sa.Column('size_bytes', sa.BigInteger(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('removed_at', sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade():
    op.drop_table('backup_runs')
    op.drop_table('backup_link')
