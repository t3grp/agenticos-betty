"""Dedicated persistence models for versioned Betty market snapshots.

This module deliberately has no imports into the shared model registry yet. The
migration and reader integration are separate work. Snapshot rows are isolated
by organization, immutable virtual-table identity, generation, and the existing
logical external ID; the latter remains exactly view_id|slice_key.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class BettyMarketSnapshotGeneration(Base):
    """One staging or sealed generation; validated contents are immutable."""

    __tablename__ = "betty_market_snapshot_generations"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    virtual_table_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    snapshot_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="staging"
    )
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False)
    expected_registry_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    expected_current_snapshot_id: Mapped[str | None] = mapped_column(
        String(128), nullable=True
    )
    expected_row_count: Mapped[int] = mapped_column(Integer, nullable=False)
    validated_row_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    estimated_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    validation_manifest: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB, nullable=True
    )
    refresh_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()"), nullable=False
    )
    validated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    sealed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id"],
            ["virtual_tables.organization_id", "virtual_tables.id"],
            ondelete="CASCADE",
            name="betty_market_snapshot_generations_org_table_fkey",
        ),
        CheckConstraint(
            "snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'",
            name="snapshot_id_format",
        ),
        CheckConstraint(
            "status IN ('staging', 'complete', 'invalid', 'expired')",
            name="status",
        ),
        CheckConstraint("schema_version >= 1", name="schema_version"),
        CheckConstraint("expected_registry_revision >= 1", name="expected_revision"),
        CheckConstraint(
            "expected_row_count BETWEEN 1 AND 1000",
            name="expected_row_count",
        ),
        CheckConstraint(
            "validated_row_count IS NULL OR validated_row_count >= 0",
            name="validated_row_count",
        ),
        CheckConstraint("estimated_bytes IS NULL OR estimated_bytes > 0", name="estimated_bytes"),
        CheckConstraint(
            "expected_current_snapshot_id IS NULL OR "
            "expected_current_snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}
        Index(
            "betty_market_snapshot_generations_lifecycle_idx",
            "organization_id",
            "virtual_table_id",
            "status",
            "expires_at",
        ),
    )


class BettyMarketSnapshotRegistry(Base):
    """Authoritative per-organization/table current pointer and CAS revision."""

    __tablename__ = "betty_market_snapshot_registry"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    virtual_table_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    current_snapshot_id: Mapped[str | None] = mapped_column(
        String(128), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="inactive"
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        onupdate=text("now()"),
        nullable=False,
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id"],
            ["virtual_tables.organization_id", "virtual_tables.id"],
            ondelete="CASCADE",
            name="betty_market_snapshot_registry_org_table_fkey",
        ),
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id", "current_snapshot_id"],
            [
                "betty_market_snapshot_generations.organization_id",
                "betty_market_snapshot_generations.virtual_table_id",
                "betty_market_snapshot_generations.snapshot_id",
            ],
            ondelete="RESTRICT",
            use_alter=True,
            name="betty_market_snapshot_registry_current_fkey",
        ),
        CheckConstraint("revision >= 1", name="revision"),
        CheckConstraint(
            "status IN ('inactive', 'active', 'expired', 'invalid')",
            name="status",
        ),
        CheckConstraint(
            "status <> 'active' OR current_snapshot_id IS NOT NULL",
            name="active_requires_snapshot",
        ),
        CheckConstraint(
            "current_snapshot_id IS NULL OR current_snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'",
            name="current_snapshot_id_format",
        ),
        Index(
            "betty_market_snapshot_registry_status_idx",
            "status",
            "updated_at",
        ),
    )


class BettyMarketSnapshotRow(Base):
    """One generation-isolated row with the v2 scalar scope and stable logical key."""

    __tablename__ = "betty_market_snapshot_rows"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    virtual_table_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    snapshot_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    logical_external_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False)
    view_id: Mapped[str] = mapped_column(String(255), nullable=False)
    slice_key: Mapped[str] = mapped_column(String(255), nullable=False)
    country_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sector: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role_family: Mapped[str | None] = mapped_column(String(255), nullable=True)
    capability_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    posting_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payload: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    values: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id", "snapshot_id"],
            [
                "betty_market_snapshot_generations.organization_id",
                "betty_market_snapshot_generations.virtual_table_id",
                "betty_market_snapshot_generations.snapshot_id",
            ],
            ondelete="CASCADE",
            name="betty_market_snapshot_rows_generation_fkey",
        ),
        CheckConstraint(
            "snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'",
            name="snapshot_id_format",
        ),
        CheckConstraint("schema_version >= 1", name="schema_version"),
        CheckConstraint("length(logical_external_id) <= 255", name="logical_id_length"),
        CheckConstraint(
            "logical_external_id = view_id || '|' || slice_key",
            name="logical_id_matches_key",
        ),
        CheckConstraint(
            "posting_count IS NULL OR posting_count >= 0",
            name="posting_count",
        ),
        Index(
            "betty_market_snapshot_rows_scope_idx",
            "organization_id",
            "virtual_table_id",
            "snapshot_id",
            "country_code",
            "sector",
            "role_family",
        ),
        Index(
            "betty_market_snapshot_rows_capability_idx",
            "organization_id",
            "virtual_table_id",
            "snapshot_id",
            "capability_key",
            "sector",
            "role_family",
        ),
    )
",
            name="expected_pointer_format",
        ),
        CheckConstraint(
            "status <> 'complete' OR "
            "(refresh_started_at IS NOT NULL AND created_at IS NOT NULL "
            "AND validated_at IS NOT NULL AND sealed_at IS NOT NULL "
            "AND expires_at IS NOT NULL AND validated_row_count IS NOT NULL "
            "AND validation_manifest IS NOT NULL "
            "AND jsonb_typeof(validation_manifest) = 'object' "
            "AND validation_manifest <> '{}'::jsonb "
            "AND validated_row_count = expected_row_count "
            "AND estimated_bytes IS NOT NULL "
            "AND refresh_started_at <= created_at "
            "AND created_at <= validated_at "
            "AND validated_at <= sealed_at AND sealed_at < expires_at)",
            name="complete_is_sealed",
        ),
        Index(
            "betty_market_snapshot_generations_lifecycle_idx",
            "organization_id",
            "virtual_table_id",
            "status",
            "expires_at",
        ),
    )


class BettyMarketSnapshotRegistry(Base):
    """Authoritative per-organization/table current pointer and CAS revision."""

    __tablename__ = "betty_market_snapshot_registry"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    virtual_table_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    current_snapshot_id: Mapped[str | None] = mapped_column(
        String(128), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="inactive"
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        onupdate=text("now()"),
        nullable=False,
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id"],
            ["virtual_tables.organization_id", "virtual_tables.id"],
            ondelete="CASCADE",
            name="betty_market_snapshot_registry_org_table_fkey",
        ),
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id", "current_snapshot_id"],
            [
                "betty_market_snapshot_generations.organization_id",
                "betty_market_snapshot_generations.virtual_table_id",
                "betty_market_snapshot_generations.snapshot_id",
            ],
            ondelete="RESTRICT",
            use_alter=True,
            name="betty_market_snapshot_registry_current_fkey",
        ),
        CheckConstraint("revision >= 1", name="revision"),
        CheckConstraint(
            "status IN ('inactive', 'active', 'expired', 'invalid')",
            name="status",
        ),
        CheckConstraint(
            "status <> 'active' OR current_snapshot_id IS NOT NULL",
            name="active_requires_snapshot",
        ),
        CheckConstraint(
            "current_snapshot_id IS NULL OR current_snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'",
            name="current_snapshot_id_format",
        ),
        Index(
            "betty_market_snapshot_registry_status_idx",
            "status",
            "updated_at",
        ),
    )


class BettyMarketSnapshotRow(Base):
    """One generation-isolated row with the v2 scalar scope and stable logical key."""

    __tablename__ = "betty_market_snapshot_rows"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    virtual_table_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True
    )
    snapshot_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    logical_external_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False)
    view_id: Mapped[str] = mapped_column(String(255), nullable=False)
    slice_key: Mapped[str] = mapped_column(String(255), nullable=False)
    country_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sector: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role_family: Mapped[str | None] = mapped_column(String(255), nullable=True)
    capability_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    posting_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payload: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    values: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "virtual_table_id", "snapshot_id"],
            [
                "betty_market_snapshot_generations.organization_id",
                "betty_market_snapshot_generations.virtual_table_id",
                "betty_market_snapshot_generations.snapshot_id",
            ],
            ondelete="CASCADE",
            name="betty_market_snapshot_rows_generation_fkey",
        ),
        CheckConstraint(
            "snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'",
            name="snapshot_id_format",
        ),
        CheckConstraint("schema_version >= 1", name="schema_version"),
        CheckConstraint("length(logical_external_id) <= 255", name="logical_id_length"),
        CheckConstraint(
            "logical_external_id = view_id || '|' || slice_key",
            name="logical_id_matches_key",
        ),
        CheckConstraint(
            "posting_count IS NULL OR posting_count >= 0",
            name="posting_count",
        ),
        Index(
            "betty_market_snapshot_rows_scope_idx",
            "organization_id",
            "virtual_table_id",
            "snapshot_id",
            "country_code",
            "sector",
            "role_family",
        ),
        Index(
            "betty_market_snapshot_rows_capability_idx",
            "organization_id",
            "virtual_table_id",
            "snapshot_id",
            "capability_key",
            "sector",
            "role_family",
        ),
    )
