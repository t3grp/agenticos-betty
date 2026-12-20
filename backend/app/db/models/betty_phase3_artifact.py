"""Persisted Betty Phase 3 artifacts, sign-off decisions and audit log.

Issue #387, 10-day sprint workstream 2. Until now every Phase 3 answer
was stateless: a draft artifact existed only for the length of one
request and a sign-off decision was a preview that discarded itself.
These three tables are the durable record:

- `betty_phase3_artifacts` - one saved draft artifact per row, scoped
  to an organization, synthetic by CHECK constraint, with its content
  hash and the owner roles whose sign-off it needs.
- `betty_phase3_signoff_decisions` - one recorded decision per
  (artifact, owner role): who (the signed-in user), in which domain
  role, what they decided and why. Agents cannot write here; the
  service refuses agent/API-key contexts before any insert.
- `betty_phase3_audit_log` - append-only who/when/what for every save
  and decision. No update or delete route exists for any of the three.

A fully signed-off artifact is still only a record that named owners
reviewed a draft: `commitment_state` stays `none` and nothing here
commits headcount, budget or hires. No client, person or payroll data
belongs in `body` - the service refuses payroll/compensation/person
columns before insert, and the synthetic CHECK keeps the label honest
at the database layer too.
"""

import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class BettyPhase3ArtifactState(enum.StrEnum):
    DRAFT = "draft"
    PENDING_SIGN_OFF = "pending_sign_off"
    SIGNED_OFF = "signed_off"
    CHANGES_REQUESTED = "changes_requested"
    REJECTED = "rejected"


class BettyPhase3Decision(enum.StrEnum):
    APPROVE = "approve"
    REQUEST_CHANGES = "request_changes"
    REJECT = "reject"


class BettyPhase3Artifact(Base, TimestampMixin):
    """One saved synthetic draft artifact awaiting owner sign-off."""

    __tablename__ = "betty_phase3_artifacts"

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    # Deterministic view id (`<slug>:<hash-prefix>`) from the artifact
    # builder; the row id above is the durable identity.
    artifact_id: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    owner_role: Mapped[str] = mapped_column(String(40), nullable=False)
    required_roles: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list, server_default="[]"
    )
    state: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=BettyPhase3ArtifactState.PENDING_SIGN_OFF.value,
        server_default=BettyPhase3ArtifactState.PENDING_SIGN_OFF.value,
    )
    # Synthetic by construction; the CHECK below refuses any other row.
    synthetic: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # A signed-off artifact records a review, never a commitment.
    commitment_state: Mapped[str] = mapped_column(
        String(16), nullable=False, default="none", server_default="none"
    )
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    body: Mapped[Any] = mapped_column(JSONB, nullable=False)
    # Who saved the draft: a signed-in user, or null when an agent
    # drafted it (agents draft only - they can never sign off).
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_by_kind: Mapped[str] = mapped_column(
        String(16), nullable=False, default="user", server_default="user"
    )

    __table_args__ = (
        CheckConstraint(
            "state IN ('draft', 'pending_sign_off', 'signed_off', 'changes_requested', 'rejected')",
            name="ck_betty_phase3_artifact_state",
        ),
        CheckConstraint("synthetic IS TRUE", name="ck_betty_phase3_artifact_synthetic"),
        CheckConstraint("commitment_state = 'none'", name="ck_betty_phase3_artifact_no_commit"),
        CheckConstraint(
            "created_by_kind IN ('user', 'agent')",
            name="ck_betty_phase3_artifact_creator_kind",
        ),
        Index(
            "ix_betty_phase3_artifacts_org_state",
            "organization_id",
            "state",
            "created_at",
        ),
        Index("ix_betty_phase3_artifacts_org_slug", "organization_id", "slug"),
    )

    def __repr__(self) -> str:
        return f"<BettyPhase3Artifact({self.artifact_id}: {self.state})>"


class BettyPhase3SignoffDecision(Base, TimestampMixin):
    """One owner role's recorded decision on one artifact.

    Unique per (artifact, role): a role decides once, and the audit log
    keeps the sequence. `actor_user_id` is the signed-in person - the
    service refuses agent and API-key contexts, so a decision row can
    never be an agent signing its own draft.
    """

    __tablename__ = "betty_phase3_signoff_decisions"

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    artifact_row_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("betty_phase3_artifacts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Nulled when the user is deleted (migration 0500); `actor_label` is a
    # pseudonymous "<role>#<8 hex>" snapshot (no email or name), so the
    # history stays readable.
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_label: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    actor_role: Mapped[str] = mapped_column(String(40), nullable=False)
    decision: Mapped[str] = mapped_column(String(24), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False, default="")
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        CheckConstraint(
            "decision IN ('approve', 'request_changes', 'reject')",
            name="ck_betty_phase3_decision_value",
        ),
        UniqueConstraint(
            "artifact_row_id",
            "actor_role",
            name="uq_betty_phase3_decision_artifact_role",
        ),
    )

    def __repr__(self) -> str:
        return f"<BettyPhase3SignoffDecision({self.actor_role}: {self.decision})>"


class BettyPhase3AuditEntry(Base, TimestampMixin):
    """Append-only who/when/what for artifact saves and decisions.

    `detail` carries labels only (slug, role, decision, resulting
    state) - never artifact bodies, rationales or caller values.
    """

    __tablename__ = "betty_phase3_audit_log"

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    # SET NULL, not CASCADE (migration 0500): deleting an artifact row must
    # not delete its audit trail. `detail["slug"]` keeps the artifact name.
    artifact_row_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("betty_phase3_artifacts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    event: Mapped[str] = mapped_column(String(48), nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_kind: Mapped[str] = mapped_column(String(16), nullable=False)
    actor_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    detail: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    __table_args__ = (
        CheckConstraint(
            "actor_kind IN ('user', 'agent', 'system')",
            name="ck_betty_phase3_audit_actor_kind",
        ),
        Index(
            "ix_betty_phase3_audit_org_created",
            "organization_id",
            "created_at",
        ),
    )

    def __repr__(self) -> str:
        return f"<BettyPhase3AuditEntry({self.event} by {self.actor_kind})>"
