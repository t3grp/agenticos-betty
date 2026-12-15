"""Per-member Betty product entitlements, separate from organization roles."""

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class BettyViewerScope(Base, TimestampMixin):
    """A Betty Next-shaped entitlement attached to one current organization member."""

    __tablename__ = "betty_viewer_scopes"

    organization_id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    role_code: Mapped[str] = mapped_column(String(16), nullable=False)
    country_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(String(128)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    industry_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(String(128)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    role_family_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(String(128)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    feature_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(String(128)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    environment_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(String(128)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    field_redaction_policy: Mapped[str] = mapped_column(String(32), nullable=False)
    export_policy: Mapped[str] = mapped_column(String(16), nullable=False)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by_user_id: Mapped[UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "user_id"],
            ["organization_members.organization_id", "organization_members.user_id"],
            ondelete="CASCADE",
            name="betty_viewer_scopes_membership_fkey",
        ),
        CheckConstraint("role_code IN ('viewer', 'admin')", name="role_code"),
        CheckConstraint(
            "field_redaction_policy IN ('admin', 'aggregate_only', 'default_deny', 'scoped_detail')",
            name="field_redaction_policy",
        ),
        CheckConstraint("export_policy IN ('enabled', 'disabled')", name="export_policy"),
    )

    def __repr__(self) -> str:
        return f"<BettyViewerScope(organization_id={self.organization_id}, user_id={self.user_id})>"
