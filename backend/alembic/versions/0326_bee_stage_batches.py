"""BEE staged rows for the workflow intake, promote and write steps.

Revision ID: 0326_bee_stage_batches
Revises: 0325_merge_t3_rooms_v173
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0326_bee_stage_batches"
down_revision: str | None = "0325_merge_t3_rooms_v173"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "bee_stage_batches",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("revision", sa.String(128), nullable=False),
        sa.Column("table_name", sa.String(64), nullable=False),
        sa.Column("row_count", sa.Integer(), nullable=False),
        sa.Column("rows", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_bee_stage_batches_organization_id"),
        "bee_stage_batches",
        ["organization_id"],
    )
    op.create_index(
        op.f("ix_bee_stage_batches_expires_at"),
        "bee_stage_batches",
        ["expires_at"],
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_bee_stage_batches_expires_at"), table_name="bee_stage_batches")
    op.drop_index(op.f("ix_bee_stage_batches_organization_id"), table_name="bee_stage_batches")
    op.drop_table("bee_stage_batches")
