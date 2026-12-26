"""Pure eligibility check for a staged Betty market snapshot promotion.

The registry and eligibility decision are fresh promotion-time inputs. This function
is only a preflight decision: the caller must repeat the checks against current
database state and atomically switch the generation pointer in one transaction.
This module performs no reads, writes, activation, or persistence.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import re


_IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")


@dataclass(frozen=True)
class SnapshotRegistry:
    """Fresh authoritative organization/table generation state at promotion time."""

    organization_id: str
    table_id: str
    current_snapshot_id: str | None
    revision: int
    active: bool
    expires_at: datetime


@dataclass(frozen=True)
class SnapshotCandidate:
    """Sealed generation and the registry pointer/revision observed at its start."""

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


@dataclass(frozen=True)
class PromotionEligibility:
    """Fresh enforcement and grant decisions, independent of candidate evidence."""

    organization_id: str
    table_id: str
    registry_revision: int
    checked_at: datetime
    enforcement_active: bool
    grants_verified: bool


def _valid_identifier(value: object, *, optional: bool = False) -> bool:
    if optional and value is None:
        return True
    return isinstance(value, str) and _IDENTIFIER.fullmatch(value) is not None


def _valid_revision(value: object) -> bool:
    # bool is an int subclass, so use an exact type check.
    return type(value) is int and value >= 1


def _utc_instant(value: object) -> datetime | None:
    """Normalize an aware datetime to UTC; reject malformed zones/conversions."""
    if not isinstance(value, datetime) or value.tzinfo is None:
        return None
    try:
        if value.utcoffset() is None:
            return None
        return value.astimezone(timezone.utc)
    except Exception:
        # Custom tzinfo implementations and extreme offsets can fail conversion.
        return None


def can_promote_snapshot(
    registry: SnapshotRegistry,
    candidate: SnapshotCandidate,
    eligibility: PromotionEligibility,
    *,
    now: datetime,
) -> bool:
    """Return whether the candidate is eligible for atomic promotion.

    Eligibility must have been freshly checked at exactly the supplied promotion
    instant. All timestamp ordering uses UTC instants. Missing or malformed state
    fails closed.
    """
    if not (
        isinstance(registry, SnapshotRegistry)
        and isinstance(candidate, SnapshotCandidate)
        and isinstance(eligibility, PromotionEligibility)
    ):
        return False

    now_utc = _utc_instant(now)
    if now_utc is None:
        return False

    timestamp_values = (
        registry.expires_at,
        candidate.refresh_started_at,
        candidate.created_at,
        candidate.validated_at,
        candidate.sealed_at,
        candidate.expires_at,
        eligibility.checked_at,
    )
    timestamps = tuple(_utc_instant(value) for value in timestamp_values)
    if any(value is None for value in timestamps):
        return False
    (
        registry_expires,
        started,
        created,
        validated,
        sealed,
        candidate_expires,
        eligibility_checked,
    ) = timestamps

    if not all(
        (
            _valid_identifier(registry.organization_id),
            _valid_identifier(registry.table_id),
            _valid_identifier(registry.current_snapshot_id, optional=True),
            _valid_revision(registry.revision),
            type(registry.active) is bool and registry.active is True,
            _valid_identifier(candidate.organization_id),
            _valid_identifier(candidate.table_id),
            _valid_identifier(candidate.snapshot_id),
            _valid_revision(candidate.expected_registry_revision),
            _valid_identifier(
                candidate.expected_current_snapshot_id, optional=True
            ),
            type(candidate.complete) is bool and candidate.complete is True,
            type(candidate.validation_passed) is bool
            and candidate.validation_passed is True,
            type(candidate.sealed) is bool and candidate.sealed is True,
            _valid_identifier(eligibility.organization_id),
            _valid_identifier(eligibility.table_id),
            _valid_revision(eligibility.registry_revision),
            type(eligibility.enforcement_active) is bool
            and eligibility.enforcement_active is True,
            type(eligibility.grants_verified) is bool
            and eligibility.grants_verified is True,
        )
    ):
        return False

    return (
        candidate.organization_id == registry.organization_id
        and candidate.table_id == registry.table_id
        and eligibility.organization_id == registry.organization_id
        and eligibility.table_id == registry.table_id
        and candidate.expected_registry_revision == registry.revision
        and eligibility.registry_revision == registry.revision
        and candidate.expected_current_snapshot_id
        == registry.current_snapshot_id
        and candidate.snapshot_id != registry.current_snapshot_id
        and started <= created <= validated <= sealed <= now_utc
        and eligibility_checked == now_utc
        and registry_expires > now_utc
        and candidate_expires > now_utc
    )


@dataclass(frozen=True)
class CurrentSnapshot:
    """Fresh current-generation state used for one read-eligibility decision."""

    organization_id: str
    table_id: str
    snapshot_id: str
    revision: int
    active: bool
    complete: bool
    sealed: bool
    expires_at: datetime


@dataclass(frozen=True)
class SnapshotReadDecision:
    """Fresh authorization decision bound to one viewer and one snapshot request."""

    viewer_id: str
    organization_id: str
    table_id: str
    snapshot_id: str
    registry_revision: int
    checked_at: datetime
    enforcement_active: bool
    authorized: bool


def can_read_snapshot(
    current: CurrentSnapshot,
    decision: SnapshotReadDecision,
    *,
    viewer_id: str,
    organization_id: str,
    table_id: str,
    snapshot_id: str,
    now: datetime,
) -> bool:
    """Return whether this viewer may read the current aggregate snapshot.

    The decision must be freshly checked at the supplied UTC instant and bound to
    this exact viewer, organization, table, snapshot, and registry revision. This
    aggregate gate does not replace row-level scope filtering: callers must still
    filter each returned row by the viewer's granted dimensions.
    """
    if not (
        isinstance(current, CurrentSnapshot)
        and isinstance(decision, SnapshotReadDecision)
    ):
        return False

    now_utc = _utc_instant(now)
    expires_utc = _utc_instant(current.expires_at)
    checked_utc = _utc_instant(decision.checked_at)
    if now_utc is None or expires_utc is None or checked_utc is None:
        return False

    if not all(
        (
            _valid_identifier(current.organization_id),
            _valid_identifier(current.table_id),
            _valid_identifier(current.snapshot_id),
            _valid_revision(current.revision),
            type(current.active) is bool and current.active is True,
            type(current.complete) is bool and current.complete is True,
            type(current.sealed) is bool and current.sealed is True,
            _valid_identifier(decision.viewer_id),
            _valid_identifier(decision.organization_id),
            _valid_identifier(decision.table_id),
            _valid_identifier(decision.snapshot_id),
            _valid_revision(decision.registry_revision),
            type(decision.enforcement_active) is bool
            and decision.enforcement_active is True,
            type(decision.authorized) is bool and decision.authorized is True,
            _valid_identifier(viewer_id),
            _valid_identifier(organization_id),
            _valid_identifier(table_id),
            _valid_identifier(snapshot_id),
        )
    ):
        return False

    return (
        current.organization_id == organization_id
        and current.table_id == table_id
        and current.snapshot_id == snapshot_id
        and current.snapshot_id != ""
        and decision.viewer_id == viewer_id
        and decision.organization_id == organization_id
        and decision.table_id == table_id
        and decision.snapshot_id == snapshot_id
        and decision.registry_revision == current.revision
        and checked_utc == now_utc
        and expires_utc > now_utc
    )
