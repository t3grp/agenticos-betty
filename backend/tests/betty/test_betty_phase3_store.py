"""Artifact persistence + sign-off audit: the durable record's rules.

State derivation is pure; save/decision paths run against a fake
session so the refusals (agent/API-key actor, payroll columns, hash
mismatch, wrong role, duplicate decision) and the audit rows are
pinned without a database. The migration itself is exercised by the
migration suite, not here.
"""

import hashlib
import uuid
from typing import Any

import pytest

from app.betty_phase3.phase3_artifacts import content_hash
from app.core.exceptions import AuthorizationError, ValidationError
from app.core.permissions import AuthContext, OrgRoleName
from app.db.models.betty_phase3_artifact import (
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
    return AuthContext(user_id=uuid.uuid4(), organization_id=uuid.uuid4(), role=role, **kwargs)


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
