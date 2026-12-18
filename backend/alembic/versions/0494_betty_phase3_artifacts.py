"""Betty Phase 3 artifact persistence, sign-off decisions, audit log.

Issue #387: saved draft artifacts scoped to an organization, one
recorded decision per (artifact, owner role), and an append-only
who/when/what audit log. Synthetic-only and commitment-free by CHECK
constraint: a signed-off artifact records that named owners reviewed a
draft, it commits no headcount, budget or hire.

Revision ID: 0494_betty_phase3_artifacts
Revises: 0493_merge_betty_v11260
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0494_betty_phase3_artifacts"
down_revision: str = "0493_merge_betty_v11260"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    op.create_table(
        "betty_phase3_artifacts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("artifact_id", sa.String(120), nullable=False),
        sa.Column("slug", sa.String(80), nullable=False),
        sa.Column("kind", sa.String(80), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("owner_role", sa.String(40), nullable=False),
        sa.Column(
            "required_roles",
            postgresql.JSONB(),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("state", sa.String(24), nullable=False, server_default="pending_sign_off"),
        sa.Column("synthetic", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("commitment_state", sa.String(16), nullable=False, server_default="none"),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("body", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_by_kind", sa.String(16), nullable=False, server_default="user"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "state IN ('draft', 'pending_sign_off', 'signed_off', 'changes_requested', 'rejected')",
            name="ck_betty_phase3_artifact_state",
        ),
        sa.CheckConstraint("synthetic IS TRUE", name="ck_betty_phase3_artifact_synthetic"),
        sa.CheckConstraint("commitment_state = 'none'", name="ck_betty_phase3_artifact_no_commit"),
        sa.CheckConstraint(
            "created_by_kind IN ('user', 'agent')",
            name="ck_betty_phase3_artifact_creator_kind",
        ),
    )
    op.create_index(
        "ix_betty_phase3_artifacts_org_state",
        "betty_phase3_artifacts",
        ["organization_id", "state", "created_at"],
    )
    op.create_index(
        "ix_betty_phase3_artifacts_org_slug",
        "betty_phase3_artifacts",
        ["organization_id", "slug"],
    )
    op.create_table(
        "betty_phase3_signoff_decisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "artifact_row_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("betty_phase3_artifacts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("actor_role", sa.String(40), nullable=False),
        sa.Column("decision", sa.String(24), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False, server_default=""),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "decision IN ('approve', 'request_changes', 'reject')",
            name="ck_betty_phase3_decision_value",
        ),
        sa.UniqueConstraint(
            "artifact_row_id",
            "actor_role",
            name="uq_betty_phase3_decision_artifact_role",
        ),
    )
    op.create_index(
        "ix_betty_phase3_signoff_decisions_artifact_row_id",
        "betty_phase3_signoff_decisions",
        ["artifact_row_id"],
    )
    op.create_table(
        "betty_phase3_audit_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "artifact_row_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("betty_phase3_artifacts.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("event", sa.String(48), nullable=False),
        sa.Column(
            "actor_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("actor_kind", sa.String(16), nullable=False),
        sa.Column("actor_role", sa.String(40), nullable=True),
        sa.Column("detail", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "actor_kind IN ('user', 'agent', 'system')",
            name="ck_betty_phase3_audit_actor_kind",
        ),
    )
    op.create_index(
        "ix_betty_phase3_audit_log_artifact_row_id",
        "betty_phase3_audit_log",
        ["artifact_row_id"],
    )
    op.create_index(
        "ix_betty_phase3_audit_org_created",
        "betty_phase3_audit_log",
        ["organization_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_table("betty_phase3_audit_log")
    op.drop_table("betty_phase3_signoff_decisions")
    op.drop_table("betty_phase3_artifacts")
