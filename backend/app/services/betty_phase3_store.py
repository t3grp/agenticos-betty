"""Persistence + sign-off audit for Betty Phase 3 artifacts (issue #387).

The artifact views are stateless drafts; this layer is where a draft
becomes a durable record and where an owner decision stops being a
preview. Rules, enforced here before any write:

- default-off and synthetic only, same flag as the view API; the
  router additionally requires `betty:view` (owner/admin);
- agents draft only: saving a draft needs a signed-in person on this
  surface, and recording a decision refuses agent runs, API keys and
  subject-less contexts outright - a decision row is always a named
  person acting in a named owner role. "A person" means the person
  themselves (`in_person_for`): not a routine or scheduled run, a
  publisher fallback, a key without personal consent, or an active
  impersonator;
- owner-gated: the decision role must be one of the artifact's
  required roles, each role decides once, one person decides at most
  one role of an artifact, and the artifact state is derived from the
  recorded decisions, never set by a caller;
- separation of duties: the submitter who saved an artifact
  (`created_by_user_id`) can never record a sign-off decision on it -
  a different owner/admin person must decide. An agent-drafted
  artifact (no submitter user) is exactly the draft an owner signs;
  a user-submitted artifact whose submitter is unknown is refused,
  because distinctness cannot be verified. Each such refusal appends a
  labels-only audit row;
- concurrency: the artifact row is locked (`FOR UPDATE`) while a
  decision is recorded, so two role decisions cannot leave the derived
  state stale;
- snapshot integrity: sign-off re-verifies that the stored body
  still matches its recorded content hash, so a stale or altered
  snapshot cannot be signed - save a fresh draft instead. (No
  supersede chain yet: a newer draft of the same slug does not
  invalidate an older pending row.)
- no autonomous commit: even `signed_off` is only a record that owners
  reviewed a draft. `commitment_state` stays `none`; nothing here
  commits headcount, budget or hires, and there is no route that does;
- payroll/compensation/person columns are refused anywhere in the
  artifact body before insert (field names only, values never logged);
- every save and decision appends an audit row (who/when/what, labels
  only). There is no update or delete path for artifacts, decisions
  or audit entries, and the audit table refuses direct UPDATE/DELETE
  in the database itself (migration 0500). A decision keeps a
  pseudonymous `actor_label` (owner role plus 8 hex of a hash, never an
  email or name), so it outlives the user row; an audit row keeps its
  artifact slug in `detail` and outlives the artifact row.
"""

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Any, Literal, NoReturn, cast

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.betty_phase3.phase3_artifacts import (
    ARTIFACT_SPECS,
    build_artifact,
    content_hash,
    forbidden_columns_in,
)
from app.core.exceptions import AuthorizationError, NotFoundError, ValidationError
from app.core.permissions import AuthContext, OrgRoleName
from app.db.models.betty_phase3_artifact import (
    BettyPhase3Artifact,
    BettyPhase3ArtifactState,
    BettyPhase3AuditEntry,
    BettyPhase3SignoffDecision,
)
from app.schemas.betty_phase3 import (
    Phase3StoredEnvelope,
    SaveArtifactRequest,
    SignOffDecisionRequest,
)
from app.services.betty_phase3 import _require_enabled
from app.services.personal_policy import in_person_for

OWNER_PLATFORM_ROLES = frozenset({OrgRoleName.OWNER.value, OrgRoleName.ADMIN.value})


def derive_state(
    required_roles: list[str], decisions: list[dict[str, Any]]
) -> BettyPhase3ArtifactState:
    """Artifact state from its recorded decisions, and nothing else.

    Any rejection rejects; any changes-requested sends it back; all
    required roles approving signs it off (a review record, still no
    commitment); anything else is still pending.
    """
    by_role = {entry["actor_role"]: entry["decision"] for entry in decisions}
    values = set(by_role.values())
    if "reject" in values:
        return BettyPhase3ArtifactState.REJECTED
    if "request_changes" in values:
        return BettyPhase3ArtifactState.CHANGES_REQUESTED
    if required_roles and all(by_role.get(role) == "approve" for role in required_roles):
        return BettyPhase3ArtifactState.SIGNED_OFF
    return BettyPhase3ArtifactState.PENDING_SIGN_OFF


def _require_person(ctx: AuthContext, action: str) -> uuid.UUID:
    """The signed-in person themselves, never an agent, key, routine or impersonator.

    `in_person_for` is the gate that excludes fired routines, publisher
    fallbacks and keys without personal consent; an active impersonator
    is refused beside it.
    """
    if (
        ctx.user_id is None
        or ctx.api_key_id is not None
        or ctx.acts_as_agent
        or not in_person_for(ctx)
        or ctx.is_impersonated
    ):
        raise AuthorizationError(message=f"Only a signed-in person may {action}; agents draft only")
    if ctx.role not in OWNER_PLATFORM_ROLES:
        raise AuthorizationError(message=f"Only an organization owner or admin may {action}")
    return ctx.user_id


def _audit(
    ctx: AuthContext,
    *,
    event: str,
    artifact_row_id: uuid.UUID | None,
    actor_role: str | None,
    detail: dict[str, Any],
) -> BettyPhase3AuditEntry:
    return BettyPhase3AuditEntry(
        organization_id=ctx.organization_id,
        artifact_row_id=artifact_row_id,
        event=event,
        actor_user_id=ctx.user_id,
        actor_kind="user",
        actor_role=actor_role,
        detail=detail,
    )


async def _refuse_and_audit(
    db: AsyncSession,
    ctx: AuthContext,
    row: BettyPhase3Artifact,
    *,
    role: str,
    reason: str,
    error: AuthorizationError,
) -> NoReturn:
    """Append a labels-only refusal row, commit it, then raise `error`.

    Only the artifact slug, the requested role and a fixed reason label
    are recorded; no body, rationale or caller value.
    """
    db.add(
        _audit(
            ctx,
            event="sign_off_refused",
            artifact_row_id=row.id,
            actor_role=role,
            detail={"slug": row.slug, "reason": reason, "commitment_state": "none"},
        )
    )
    await db.commit()
    raise error


def actor_label(organization_id: uuid.UUID, user_id: uuid.UUID, role: str) -> str:
    """A stable pseudonymous signer label: owner role plus 8 hex of a hash.

    `<role>#<first 8 hex of sha256("<organization_id>:<user_id>")>`. It
    holds no email or name, so it can stay on a decision after the user
    row is deleted. Migration 0500 backfills existing rows the same way.
    """
    digest = hashlib.sha256(f"{organization_id}:{user_id}".encode()).hexdigest()
    return f"{role}#{digest[:8]}"


def _artifact_answer(
    row: BettyPhase3Artifact, decisions: list[BettyPhase3SignoffDecision]
) -> dict[str, Any]:
    decision_rows = [
        {
            "actor_user_id": str(entry.actor_user_id) if entry.actor_user_id else None,
            "actor_label": entry.actor_label,
            "actor_role": entry.actor_role,
            "decision": entry.decision,
            "rationale": entry.rationale,
            "decided_at": entry.decided_at.isoformat(),
        }
        for entry in decisions
    ]
    decided_roles = {entry["actor_role"] for entry in decision_rows}
    return {
        "id": str(row.id),
        "artifact_id": row.artifact_id,
        "slug": row.slug,
        "kind": row.kind,
        "title": row.title,
        "owner_role": row.owner_role,
        "required_roles": list(row.required_roles),
        "state": row.state,
        "synthetic": True,
        "commits_nothing": True,
        "commitment_state": row.commitment_state,
        "content_hash": row.content_hash,
        "body": row.body,
        "created_by_user_id": (str(row.created_by_user_id) if row.created_by_user_id else None),
        "created_by_kind": row.created_by_kind,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "sign_off": {
            "state": row.state,
            "required_roles": list(row.required_roles),
            "missing_roles": [role for role in row.required_roles if role not in decided_roles],
            "decisions": decision_rows,
        },
    }


def _envelope(row: BettyPhase3Artifact, data: Any) -> Phase3StoredEnvelope:
    return Phase3StoredEnvelope(
        state=cast(
            Literal["draft", "pending_sign_off", "signed_off", "changes_requested", "rejected"],
            row.state,
        ),
        source_modules=[row.slug],
        data=data,
    )


async def _decisions_for(
    db: AsyncSession, artifact_row_id: uuid.UUID
) -> list[BettyPhase3SignoffDecision]:
    result = await db.execute(
        select(BettyPhase3SignoffDecision)
        .where(BettyPhase3SignoffDecision.artifact_row_id == artifact_row_id)
        .order_by(BettyPhase3SignoffDecision.decided_at)
    )
    return list(result.scalars().all())


async def _get_row(
    db: AsyncSession, ctx: AuthContext, row_id: uuid.UUID, *, lock: bool = False
) -> BettyPhase3Artifact:
    statement = select(BettyPhase3Artifact).where(
        BettyPhase3Artifact.id == row_id,
        BettyPhase3Artifact.organization_id == ctx.organization_id,
    )
    if lock:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    result = await db.execute(statement)
    row = result.scalar_one_or_none()
    if row is None:
        raise NotFoundError(message="Saved Phase 3 artifact not found")
    return row


async def save_artifact(
    db: AsyncSession, ctx: AuthContext, request: SaveArtifactRequest
) -> Phase3StoredEnvelope:
    """Persist one artifact view as a draft awaiting owner sign-off."""
    _require_enabled()
    user_id = _require_person(ctx, "save a Phase 3 artifact draft")
    spec = ARTIFACT_SPECS.get(request.slug)
    if spec is None:
        raise ValidationError(
            message="Unknown Phase 3 artifact",
            details={"slug": request.slug, "allowed": sorted(ARTIFACT_SPECS)},
        )
    bad = forbidden_columns_in(request.body)
    if bad:
        raise ValidationError(
            message="Payroll/compensation columns are refused on this surface",
            details={"fields": bad},
        )
    if content_hash(request.body) != request.content_hash:
        raise ValidationError(
            message="Artifact content hash does not match the body",
            details={"slug": request.slug},
        )
    # Re-derive the named artifact from the registry: title, kind and
    # required roles come from the spec, never from the caller.
    artifact = build_artifact(request.slug, request.body)
    row = BettyPhase3Artifact(
        organization_id=ctx.organization_id,
        artifact_id=artifact["artifact_id"],
        slug=spec.slug,
        kind=spec.kind,
        title=spec.title,
        owner_role=spec.owner_role,
        required_roles=list(spec.required_roles),
        state=BettyPhase3ArtifactState.PENDING_SIGN_OFF.value,
        synthetic=True,
        commitment_state="none",
        content_hash=request.content_hash,
        body=request.body,
        created_by_user_id=user_id,
        created_by_kind="user",
    )
    db.add(row)
    await db.flush()
    db.add(
        _audit(
            ctx,
            event="artifact_saved",
            artifact_row_id=row.id,
            actor_role=None,
            detail={"slug": spec.slug, "kind": spec.kind, "state": row.state},
        )
    )
    await db.commit()
    await db.refresh(row)
    return _envelope(row, {"artifact": _artifact_answer(row, [])})


async def list_saved_artifacts(db: AsyncSession, ctx: AuthContext) -> Phase3StoredEnvelope:
    """This organization's saved artifacts, newest first (no bodies)."""
    _require_enabled()
    result = await db.execute(
        select(BettyPhase3Artifact)
        .where(BettyPhase3Artifact.organization_id == ctx.organization_id)
        .order_by(BettyPhase3Artifact.created_at.desc())
        .limit(100)
    )
    rows = list(result.scalars().all())
    summaries = []
    for row in rows:
        answer = _artifact_answer(row, await _decisions_for(db, row.id))
        answer.pop("body")
        summaries.append(answer)
    return Phase3StoredEnvelope(data={"artifacts": summaries})


async def get_saved_artifact(
    db: AsyncSession, ctx: AuthContext, row_id: uuid.UUID
) -> Phase3StoredEnvelope:
    _require_enabled()
    row = await _get_row(db, ctx, row_id)
    decisions = await _decisions_for(db, row.id)
    return _envelope(row, {"artifact": _artifact_answer(row, decisions)})


async def record_sign_off(
    db: AsyncSession,
    ctx: AuthContext,
    row_id: uuid.UUID,
    request: SignOffDecisionRequest,
) -> Phase3StoredEnvelope:
    """Record one owner role's decision; derive the artifact state.

    Signing off records a review. It commits no headcount, budget or
    hire, and no later step in this layer turns it into one.
    """
    _require_enabled()
    user_id = _require_person(ctx, "record a Phase 3 sign-off decision")
    row = await _get_row(db, ctx, row_id, lock=True)
    if row.created_by_user_id is not None and row.created_by_user_id == user_id:
        await _refuse_and_audit(
            db,
            ctx,
            row,
            role=request.role,
            reason="submitter_self_sign",
            error=AuthorizationError(
                message=(
                    "The submitter of a Phase 3 artifact cannot sign off their "
                    "own artifact; a different owner must record this decision"
                ),
                details={"slug": row.slug, "role": request.role},
            ),
        )
    if row.created_by_kind == "user" and row.created_by_user_id is None:
        await _refuse_and_audit(
            db,
            ctx,
            row,
            role=request.role,
            reason="submitter_unverifiable",
            error=AuthorizationError(
                message=(
                    "This artifact's submitter cannot be verified, so sign-off "
                    "is refused; save a fresh draft for a different owner to sign"
                ),
                details={"slug": row.slug, "role": request.role},
            ),
        )
    if content_hash(row.body) != row.content_hash:
        raise ValidationError(
            message=(
                "This artifact snapshot is stale: its body no longer matches "
                "the recorded content hash, so it cannot be signed off; "
                "save a fresh draft"
            ),
            details={"slug": row.slug},
        )
    if request.role not in row.required_roles:
        raise AuthorizationError(
            message="That owner role is not a required sign-off for this artifact",
            details={"role": request.role, "required_roles": list(row.required_roles)},
        )
    existing = await _decisions_for(db, row.id)
    if any(entry.actor_role == request.role for entry in existing):
        raise ValidationError(
            message="That owner role has already decided on this artifact",
            details={"role": request.role},
        )
    if row.state in {
        BettyPhase3ArtifactState.SIGNED_OFF.value,
        BettyPhase3ArtifactState.REJECTED.value,
        BettyPhase3ArtifactState.CHANGES_REQUESTED.value,
    }:
        raise ValidationError(
            message="This artifact is no longer awaiting sign-off",
            details={"state": row.state},
        )
    if any(entry.actor_user_id == user_id for entry in existing):
        await _refuse_and_audit(
            db,
            ctx,
            row,
            role=request.role,
            reason="person_already_decided",
            error=AuthorizationError(
                message=(
                    "One person cannot decide more than one required role of "
                    "the same artifact; a different owner must record this role"
                ),
                details={"slug": row.slug, "role": request.role},
            ),
        )
    decision = BettyPhase3SignoffDecision(
        organization_id=ctx.organization_id,
        artifact_row_id=row.id,
        actor_user_id=user_id,
        actor_label=actor_label(ctx.organization_id, user_id, request.role),
        actor_role=request.role,
        decision=request.decision,
        rationale=request.rationale,
        decided_at=datetime.now(UTC),
    )
    db.add(decision)
    await db.flush()
    decisions = [*existing, decision]
    row.state = derive_state(
        list(row.required_roles),
        [{"actor_role": entry.actor_role, "decision": entry.decision} for entry in decisions],
    ).value
    db.add(
        _audit(
            ctx,
            event="sign_off_decision",
            artifact_row_id=row.id,
            actor_role=request.role,
            detail={
                "slug": row.slug,
                "decision": request.decision,
                "resulting_state": row.state,
                "commitment_state": "none",
            },
        )
    )
    await db.commit()
    await db.refresh(row)
    return _envelope(row, {"artifact": _artifact_answer(row, decisions)})


async def artifact_audit_log(
    db: AsyncSession, ctx: AuthContext, row_id: uuid.UUID
) -> Phase3StoredEnvelope:
    """The append-only who/when/what trail for one saved artifact."""
    _require_enabled()
    row = await _get_row(db, ctx, row_id)
    result = await db.execute(
        select(BettyPhase3AuditEntry)
        .where(
            BettyPhase3AuditEntry.artifact_row_id == row.id,
            BettyPhase3AuditEntry.organization_id == ctx.organization_id,
        )
        .order_by(BettyPhase3AuditEntry.created_at)
    )
    entries = [
        {
            "event": entry.event,
            "actor_user_id": (str(entry.actor_user_id) if entry.actor_user_id else None),
            "actor_kind": entry.actor_kind,
            "actor_role": entry.actor_role,
            "detail": entry.detail,
            "created_at": entry.created_at.isoformat() if entry.created_at else None,
        }
        for entry in result.scalars().all()
    ]
    return _envelope(row, {"audit_log": entries})
