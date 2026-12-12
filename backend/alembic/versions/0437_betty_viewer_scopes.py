"""Store Betty's per-member scope grants (issue #100).

Revision ID: 0437_betty_viewer_scopes
Revises: 0436_merge_t3_v11200
Create Date: 2026-12-12
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0437_betty_viewer_scopes"
down_revision: str | None = "0436_merge_t3_v11200"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    op.create_table(
        "betty_viewer_scopes",
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("role_code", sa.String(length=16), nullable=False),
        sa.Column(
            "country_scopes",
            postgresql.ARRAY(sa.String(length=128)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column(
            "industry_scopes",
            postgresql.ARRAY(sa.String(length=128)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column(
            "role_family_scopes",
            postgresql.ARRAY(sa.String(length=128)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column(
            "feature_scopes",
            postgresql.ARRAY(sa.String(length=128)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column(
            "environment_scopes",
            postgresql.ARRAY(sa.String(length=128)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column("field_redaction_policy", sa.String(length=32), nullable=False),
        sa.Column("export_policy", sa.String(length=16), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("betty_viewer_scopes_created_by_user_id_fkey"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by_user_id"],
            ["users.id"],
            name=op.f("betty_viewer_scopes_updated_by_user_id_fkey"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "user_id"],
            ["organization_members.organization_id", "organization_members.user_id"],
            name=op.f("betty_viewer_scopes_membership_fkey"),
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "role_code IN ('viewer', 'admin')",
            name=op.f("betty_viewer_scopes_role_code_check"),
        ),
        sa.CheckConstraint(
            "field_redaction_policy IN ('admin', 'aggregate_only', 'default_deny', 'scoped_detail')",
            name=op.f("betty_viewer_scopes_field_redaction_policy_check"),
        ),
        sa.CheckConstraint(
            "export_policy IN ('enabled', 'disabled')",
            name=op.f("betty_viewer_scopes_export_policy_check"),
        ),
        sa.PrimaryKeyConstraint(
            "organization_id", "user_id", name=op.f("betty_viewer_scopes_pkey")
        ),
    )


def downgrade() -> None:
    op.drop_table("betty_viewer_scopes")
