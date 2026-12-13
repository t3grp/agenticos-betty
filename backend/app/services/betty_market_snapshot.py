"""Pure eligibility check for a staged Betty market snapshot promotion.

This function is only a preflight decision. Its caller must recheck the registry
revision, current pointer, candidate state, enforcement and grants in the database
transaction that atomically changes the current-generation pointer. This module
performs no reads, writes, activation, or persistence.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
import re


_IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")


@dataclass(frozen=True)
class SnapshotRegistry:
    """Authoritative organization/table generation state observed at refresh start."""

    organization_id: str
    table_id: str
    current_snapshot_id: str | None
    revision: int
    active: bool
    expires_at: datetime


@dataclass(frozen=True)
class SnapshotCandidate:
    """Sealed, validated staging generation and the registry state it was based on."""

    organization_id: str
    table_id: str
    snapshot_id: str
    expected_registry_revision: int
    expected_current_snapshot_id: str | None
    refresh_started_at: datetime
    created_at: datetime
    validated_at: datetime
    sealed_at: datetime
    expires_at: datetime
    complete: bool
    validation_passed: bool
    sealed: bool
    enforcement_active: bool
    grants_verified: bool


def _valid_identifier(value: object, *, optional: bool = False) -> bool:
    if optional and value is None:
        return True
    return (
        isinstance(value, str)
        and _IDENTIFIER.fullmatch(value) is not None
    )


def _valid_revision(value: object) -> bool:
    # bool is an int subclass, so use an exact type check.
    return type(value) is int and value >= 0


def _aware(value: object) -> bool:
    if not isinstance(value, datetime) or value.tzinfo is None:
        return False
    try:
        return value.utcoffset() is not None
    except (OverflowError, ValueError):
        return False


def can_promote_snapshot(
    registry: SnapshotRegistry,
    candidate: SnapshotCandidate,
    *,
    now: datetime,
) -> bool:
    """Return whether a sealed candidate is eligible for atomic promotion.

    Missing or malformed state fails closed. All timestamps must be timezone-aware,
    and callers must provide the comparison time explicitly for deterministic use.
    """
    if not isinstance(registry, SnapshotRegistry) or not isinstance(
        candidate, SnapshotCandidate
    ):
        return False
    if not _aware(now):
        return False

    if not all(
        (
            _valid_identifier(registry.organization_id),
            _valid_identifier(registry.table_id),
            _valid_identifier(registry.current_snapshot_id, optional=True),
            _valid_revision(registry.revision),
            type(registry.active) is bool,
            registry.active is True,
            _aware(registry.expires_at),
            _valid_identifier(candidate.organization_id),
            _valid_identifier(candidate.table_id),
            _valid_identifier(candidate.snapshot_id),
            _valid_revision(candidate.expected_registry_revision),
            _valid_identifier(
                candidate.expected_current_snapshot_id, optional=True
            ),
            _aware(candidate.refresh_started_at),
            _aware(candidate.created_at),
            _aware(candidate.validated_at),
            _aware(candidate.sealed_at),
            _aware(candidate.expires_at),
            type(candidate.complete) is bool,
            candidate.complete is True,
            type(candidate.validation_passed) is bool,
            candidate.validation_passed is True,
            type(candidate.sealed) is bool,
            candidate.sealed is True,
            type(candidate.enforcement_active) is bool,
            candidate.enforcement_active is True,
            type(candidate.grants_verified) is bool,
            candidate.grants_verified is True,
        )
    ):
        return False

    try:
        return (
            candidate.organization_id == registry.organization_id
            and candidate.table_id == registry.table_id
            and candidate.expected_registry_revision == registry.revision
            and candidate.expected_current_snapshot_id
            == registry.current_snapshot_id
            and candidate.snapshot_id != registry.current_snapshot_id
            and candidate.created_at >= candidate.refresh_started_at
            and candidate.validated_at >= candidate.refresh_started_at
            and candidate.sealed_at >= candidate.validated_at
            and candidate.sealed_at <= now
            and registry.expires_at > now
            and candidate.expires_at > now
        )
    except (OverflowError, TypeError, ValueError):
        return False
