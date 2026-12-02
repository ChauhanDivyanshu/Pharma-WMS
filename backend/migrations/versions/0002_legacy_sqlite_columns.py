"""Add runtime-required columns to compatible versioned databases.

Revision ID: 0002_legacy_sqlite_columns
Revises: 0001_initial
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "0002_legacy_sqlite_columns"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade():
    inspector = inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    missing_tables = {"users", "products"} - tables
    if missing_tables:
        raise RuntimeError(
            "Cannot apply WMS compatibility migration: required tables are missing: "
            + ", ".join(sorted(missing_tables))
            + ". This database is not a compatible versioned WMS schema; "
            "do not stamp or repair it automatically."
        )

    column_specs = (
        ("users", "created_at", sa.DateTime()),
        ("products", "storage_category", sa.String(length=50)),
    )
    for table_name, column_name, column_type in column_specs:
        existing_columns = {
            column["name"] for column in inspect(op.get_bind()).get_columns(table_name)
        }
        if column_name not in existing_columns:
            # Both ORM fields are nullable. No invented timestamps or storage
            # classifications are backfilled into existing rows.
            op.add_column(
                table_name,
                sa.Column(column_name, column_type, nullable=True),
            )


def downgrade():
    raise RuntimeError(
        "Destructive schema downgrade is disabled. Restore a verified backup "
        "or apply a reviewed forward migration."
    )
