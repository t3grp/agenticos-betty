"""Artifact persistence + sign-off audit: the durable record's rules.

State derivation is pure; save/decision paths run against a fake
session so the refusals (agent/API-key actor, payroll columns, hash
mismatch, wrong role, duplicate decision, submitter signing their
own artifact, stale snapshot) and the audit rows are pinned without
a database. The migration itself is exercised by the
migration suite, not here.
"""

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Any, Self

import pytest
from sqlalchemy.dialects import postgresql

from app.betty_phase3.phase3_artifacts import content_hash
from app.core.exceptions import AuthorizationError, ValidationError
from app.core.permissions import AuthContext, OrgRoleName
from app.db.models.betty_phase3_artifact import (
    BettyPhase3Artifact,
    BettyPhase3ArtifactState,
    BettyPhase3AuditEntry,
    BettyPhase3SignoffDecision,
)
from app.schemas.betty_phase3 import SaveArtifactRequest, SignOffDecisionRequest
from app.services.betty_phase3 import ENABLED_ENV
from app.services.betty_phase3_store import (
    _require_person,
    actor_label,
    derive_state,
    record_sign_off,
    save_artifact,
)

pytestmark = [pytest.mark.anyio, pytest.mark.security]


class FakeSession:
    """Records adds; flush assigns ids the way the database would."""

    def __init__(self) -> None:
        self.added: list[Any] = []
        self.committed = False

    def add(self, row: Any) -> None:
        self.added.append(row)

    async def flush(self) -> None:
        for row in self.added:
            if getattr(row, "id", None) is None:
                row.id = uuid.uuid4()

    async def commit(self) -> None:
        self.committed = True

    async def refresh(self, row: Any) -> None:
        return None


def _ctx(role: str = OrgRoleName.OWNER, **kwargs: Any) -> AuthContext:
    kwargs.setdefault("user_id", uuid.uuid4())
    kwargs.setdefault("organization_id", uuid.uuid4())
    return AuthContext(role=role, **kwargs)


class _Result:
    """The two result shapes the store reads: one row, or decisions."""

    def __init__(self, row: Any, decisions: list[Any]) -> None:
        self._row = row
        self._decisions = decisions

    def scalar_one_or_none(self) -> Any:
        return self._row

    def scalars(self) -> Self:
        return self

    def all(self) -> list[Any]:
        return list(self._decisions)


class SignOffSession(FakeSession):
    """Serves one saved row plus its existing decisions to the store."""

    def __init__(self, row: Any, decisions: list[Any] | None = None) -> None:
        super().__init__()
        self.row = row
        self.decisions = decisions or []
        self.statements: list[Any] = []

    async def execute(self, statement: Any) -> _Result:
        self.statements.append(statement)
        table = statement.get_final_froms()[0].name
        row = self.row if table == "betty_phase3_artifacts" else None
        return _Result(row, self.decisions)


def _saved_row(
    submitter_id: uuid.UUID | None,
    organization_id: uuid.UUID,
    *,
    created_by_kind: str = "user",
    body: Any = None,
    recorded_hash: str | None = None,
) -> BettyPhase3Artifact:
    body = {"queue": [{"kind": "atp_sign_off"}]} if body is None else body
    return BettyPhase3Artifact(
        id=uuid.uuid4(),
        organization_id=organization_id,
        artifact_id="atp_signoff:synthetic",
        slug="atp_signoff",
        kind="sign_off_queue",
        title="ATP sign-off queue",
        owner_role="rp_lead",
        required_roles=["rp_lead", "tsc_finance"],
        state=BettyPhase3ArtifactState.PENDING_SIGN_OFF.value,
        synthetic=True,
        commitment_state="none",
        content_hash=recorded_hash if recorded_hash is not None else content_hash(body),
        body=body,
        created_by_user_id=submitter_id,
        created_by_kind=created_by_kind,
        created_at=datetime.now(UTC),
    )


def _decision(role: str, actor_id: uuid.UUID, organization_id: uuid.UUID) -> Any:
    return BettyPhase3SignoffDecision(
        id=uuid.uuid4(),
        organization_id=organization_id,
        artifact_row_id=uuid.uuid4(),
        actor_user_id=actor_id,
        actor_role=role,
        decision="approve",
        rationale="",
        decided_at=datetime.now(UTC),
    )


def _sign_request(role: str = "rp_lead") -> SignOffDecisionRequest:
    return SignOffDecisionRequest(
        data_classification="synthetic",
        role=role,  # type: ignore[arg-type]
        decision="approve",
    )


def _assert_only_refusal_audit(db: SignOffSession, reason: str) -> None:
    """A refused decision writes one labels-only audit row and nothing else."""
    assert len(db.added) == 1
    entry = db.added[0]
    assert isinstance(entry, BettyPhase3AuditEntry)
    assert entry.event == "sign_off_refused"
    assert entry.detail == {"slug": "atp_signoff", "reason": reason, "commitment_state": "none"}
    assert db.committed


def test_derive_state_from_decisions_only():
    roles = ["rp_lead", "tsc_finance"]
    assert derive_state(roles, []) is BettyPhase3ArtifactState.PENDING_SIGN_OFF
    assert (
        derive_state(roles, [{"actor_role": "rp_lead", "decision": "approve"}])
        is BettyPhase3ArtifactState.PENDING_SIGN_OFF
    )
    assert (
        derive_state(
            roles,
            [
                {"actor_role": "rp_lead", "decision": "approve"},
                {"actor_role": "tsc_finance", "decision": "approve"},
            ],
        )
        is BettyPhase3ArtifactState.SIGNED_OFF
    )
    assert (
        derive_state(roles, [{"actor_role": "rp_lead", "decision": "reject"}])
        is BettyPhase3ArtifactState.REJECTED
    )
    assert (
        derive_state(roles, [{"actor_role": "rp_lead", "decision": "request_changes"}])
        is BettyPhase3ArtifactState.CHANGES_REQUESTED
    )


def test_decision_actor_survives_user_delete():
    column = BettyPhase3SignoffDecision.__table__.c.actor_user_id
    assert column.nullable
    assert {fk.ondelete for fk in column.foreign_keys} == {"SET NULL"}
    assert BettyPhase3SignoffDecision.__table__.c.actor_label.nullable is False


def test_audit_rows_outlive_their_artifact_row():
    column = BettyPhase3AuditEntry.__table__.c.artifact_row_id
    assert column.nullable
    assert {fk.ondelete for fk in column.foreign_keys} == {"SET NULL"}


def test_actor_label_is_pseudonymous_and_stable():
    org, user = uuid.uuid4(), uuid.uuid4()
    label = actor_label(org, user, "rp_lead")
    digest = hashlib.sha256(f"{org}:{user}".encode()).hexdigest()
    assert label == f"rp_lead#{digest[:8]}"
    assert label == actor_label(org, user, "rp_lead")
    assert label != actor_label(org, uuid.uuid4(), "rp_lead")
    assert "@" not in label
    assert str(user) not in label


def test_agents_and_api_keys_cannot_sign():
    with pytest.raises(AuthorizationError):
        _require_person(_ctx(api_key_id=uuid.uuid4()), "sign")
    with pytest.raises(AuthorizationError):
        _require_person(_ctx(role=OrgRoleName.MEMBER), "sign")
    assert _require_person(_ctx(), "sign") is not None


async def test_save_artifact_persists_draft_and_audit(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    body = {"queue": [{"kind": "atp_sign_off"}]}
    db = FakeSession()
    answer = await save_artifact(
        db,  # type: ignore[arg-type]
        _ctx(),
        SaveArtifactRequest(
            data_classification="synthetic",
            slug="atp_signoff",
            body=body,
            content_hash=content_hash(body),
        ),
    )
    assert answer.persisted is True
    assert answer.commits_nothing is True
    assert answer.commitment_state == "none"
    artifact = answer.data["artifact"]
    assert artifact["state"] == "pending_sign_off"
    assert artifact["sign_off"]["missing_roles"] == artifact["required_roles"]
    events = [row.event for row in db.added if hasattr(row, "event")]
    assert events == ["artifact_saved"]
    assert db.committed


async def test_save_refuses_payroll_and_hash_mismatch(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    body = {"rows": [{"salary": 1}]}
    with pytest.raises(ValidationError, match="refused"):
        await save_artifact(
            FakeSession(),  # type: ignore[arg-type]
            _ctx(),
            SaveArtifactRequest(
                data_classification="synthetic",
                slug="orchestrator",
                body=body,
                content_hash=content_hash(body),
            ),
        )
    with pytest.raises(ValidationError, match="hash"):
        await save_artifact(
            FakeSession(),  # type: ignore[arg-type]
            _ctx(),
            SaveArtifactRequest(
                data_classification="synthetic",
                slug="orchestrator",
                body={"brief": {}},
                content_hash="0" * 64,
            ),
        )


async def test_sign_off_refuses_agent_context_before_any_write(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    db = FakeSession()
    with pytest.raises(AuthorizationError, match="agents draft only"):
        await record_sign_off(
            db,  # type: ignore[arg-type]
            _ctx(api_key_id=uuid.uuid4()),
            uuid.uuid4(),
            SignOffDecisionRequest(
                data_classification="synthetic",
                role="rp_lead",
                decision="approve",
            ),
        )
    assert db.added == []


async def test_submitter_cannot_sign_own_artifact(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    submitter = _ctx()
    row = _saved_row(submitter.user_id, submitter.organization_id)
    db = SignOffSession(row)
    with pytest.raises(AuthorizationError, match="different owner"):
        await record_sign_off(db, submitter, row.id, _sign_request())  # type: ignore[arg-type]
    _assert_only_refusal_audit(db, "submitter_self_sign")
    assert row.state == BettyPhase3ArtifactState.PENDING_SIGN_OFF.value


async def test_unknown_submitter_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    row = _saved_row(None, signer.organization_id, created_by_kind="user")
    db = SignOffSession(row)
    with pytest.raises(AuthorizationError, match="submitter cannot be verified"):
        await record_sign_off(db, signer, row.id, _sign_request())  # type: ignore[arg-type]
    _assert_only_refusal_audit(db, "submitter_unverifiable")


async def test_agent_principal_cannot_sign(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    agent = _ctx(principal_agent_id=uuid.uuid4())
    row = _saved_row(uuid.uuid4(), agent.organization_id)
    db = SignOffSession(row)
    with pytest.raises(AuthorizationError, match="agents draft only"):
        await record_sign_off(db, agent, row.id, _sign_request())  # type: ignore[arg-type]
    assert db.added == []
    assert not db.committed


async def test_stale_snapshot_cannot_be_signed(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    row = _saved_row(
        uuid.uuid4(),
        signer.organization_id,
        body={"queue": [{"kind": "changed_after_save"}]},
        recorded_hash=content_hash({"queue": [{"kind": "atp_sign_off"}]}),
    )
    db = SignOffSession(row)
    with pytest.raises(ValidationError, match="stale"):
        await record_sign_off(db, signer, row.id, _sign_request())  # type: ignore[arg-type]
    assert db.added == []
    assert not db.committed
    assert row.state == BettyPhase3ArtifactState.PENDING_SIGN_OFF.value


async def test_different_owner_signs_off_and_commits_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    submitter_id = uuid.uuid4()
    row = _saved_row(submitter_id, signer.organization_id)
    first = _decision("rp_lead", uuid.uuid4(), signer.organization_id)
    db = SignOffSession(row, decisions=[first])
    answer = await record_sign_off(
        db,  # type: ignore[arg-type]
        signer,
        row.id,
        _sign_request(role="tsc_finance"),
    )
    assert answer.state == BettyPhase3ArtifactState.SIGNED_OFF.value
    assert answer.commits_nothing is True
    assert answer.commitment_state == "none"
    artifact = answer.data["artifact"]
    assert artifact["created_by_user_id"] == str(submitter_id)
    assert artifact["sign_off"]["missing_roles"] == []
    actors = {entry["actor_user_id"] for entry in artifact["sign_off"]["decisions"]}
    assert str(signer.user_id) in actors
    assert str(submitter_id) not in actors
    events = [entry.event for entry in db.added if hasattr(entry, "event")]
    assert events == ["sign_off_decision"]
    assert db.committed


async def test_owner_can_sign_agent_drafted_artifact(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    row = _saved_row(None, signer.organization_id, created_by_kind="agent")
    db = SignOffSession(row)
    answer = await record_sign_off(db, signer, row.id, _sign_request())  # type: ignore[arg-type]
    assert answer.state == BettyPhase3ArtifactState.PENDING_SIGN_OFF.value
    assert answer.data["artifact"]["sign_off"]["missing_roles"] == ["tsc_finance"]
    assert answer.commitment_state == "none"
    assert db.committed


@pytest.mark.parametrize(
    "context",
    [
        {"routine_id": uuid.uuid4()},
        {"fired_as_creator": "schedule"},
        {"subject_is_publisher_fallback": True},
        {"is_impersonated": True},
    ],
    ids=["routine", "fired_as_creator", "publisher_fallback", "impersonated"],
)
async def test_non_person_contexts_cannot_sign_or_save(
    monkeypatch: pytest.MonkeyPatch, context: dict[str, Any]
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    ctx = _ctx(**context)
    assert ctx.user_id is not None
    row = _saved_row(uuid.uuid4(), ctx.organization_id)
    db = SignOffSession(row)
    with pytest.raises(AuthorizationError, match="agents draft only"):
        await record_sign_off(db, ctx, row.id, _sign_request())  # type: ignore[arg-type]
    assert db.added == []
    assert not db.committed
    body = {"brief": {}}
    with pytest.raises(AuthorizationError, match="agents draft only"):
        await save_artifact(
            db,  # type: ignore[arg-type]
            ctx,
            SaveArtifactRequest(
                data_classification="synthetic",
                slug="orchestrator",
                body=body,
                content_hash=content_hash(body),
            ),
        )
    assert db.added == []


async def test_one_person_cannot_decide_a_second_role(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    row = _saved_row(uuid.uuid4(), signer.organization_id)
    earlier = _decision("rp_lead", signer.user_id, signer.organization_id)  # type: ignore[arg-type]
    db = SignOffSession(row, decisions=[earlier])
    with pytest.raises(AuthorizationError, match="One person cannot decide more than one"):
        await record_sign_off(
            db,  # type: ignore[arg-type]
            signer,
            row.id,
            _sign_request(role="tsc_finance"),
        )
    _assert_only_refusal_audit(db, "person_already_decided")
    assert row.state == BettyPhase3ArtifactState.PENDING_SIGN_OFF.value


async def test_sign_off_locks_the_artifact_row(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    signer = _ctx()
    row = _saved_row(uuid.uuid4(), signer.organization_id)
    db = SignOffSession(row)
    await record_sign_off(db, signer, row.id, _sign_request())  # type: ignore[arg-type]
    artifact_selects = [
        statement
        for statement in db.statements
        if statement.get_final_froms()[0].name == "betty_phase3_artifacts"
    ]
    assert len(artifact_selects) == 1
    assert "FOR UPDATE" in str(artifact_selects[0].compile(dialect=postgresql.dialect()))
