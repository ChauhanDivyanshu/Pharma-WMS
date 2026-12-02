"""Persist pre-GRN carton QR identifiers and counted quantities."""
from alembic import op
import sqlalchemy as sa

revision = "0003_inward_carton_drafts"
down_revision = "0002_legacy_sqlite_columns"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "inward_carton_drafts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("line_id", sa.Integer(), sa.ForeignKey("inward_receipt_lines.id"), nullable=False),
        sa.Column("qr_code", sa.String(100), nullable=False, unique=True),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("carton_id", sa.Integer(), sa.ForeignKey("cartons.id"), nullable=True, unique=True),
        sa.CheckConstraint("quantity > 0", name="ck_inward_carton_quantity_positive"),
    )
    op.create_index("ix_inward_carton_drafts_line_id", "inward_carton_drafts", ["line_id"])


def downgrade():
    raise RuntimeError("Destructive schema downgrade disabled; restore a verified backup")
