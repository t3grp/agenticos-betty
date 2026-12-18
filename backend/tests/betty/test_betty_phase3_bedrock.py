"""The Phase 3 Bedrock seam: default-off, pinned, provenance-labelled.

Everything is synthetic and mocked: no test here reaches AWS, a
database, or any network. The resolver/runner seams are injected, so
these tests pin the gate order and the fallback labelling, while
profile resolution itself stays covered by the model-profile tests.
"""

import uuid
from types import SimpleNamespace
from typing import Any

import pytest

from app.core.exceptions import ValidationError
from app.core.permissions import AuthContext, OrgRoleName
from app.schemas.betty_phase3 import BedrockDraftRequest
from app.services import betty_phase3 as service

pytestmark = [pytest.mark.anyio, pytest.mark.security]

ORG = uuid.uuid4()
MARKER = "synthetic-task-marker"


def _ctx(organization_id: uuid.UUID = ORG) -> AuthContext:
    return AuthContext(
        user_id=uuid.uuid4(), organization_id=organization_id, role=OrgRoleName.OWNER
    )


def _request(**overrides: Any) -> BedrockDraftRequest:
    fields: dict[str, Any] = {
        "data_classification": "synthetic",
        "module": "orchestrator",
        "task": f"Draft the synthetic brief ({MARKER})",
    }
    fields.update(overrides)
    return BedrockDraftRequest(**fields)


def _enable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    monkeypatch.setenv(service.BEDROCK_ENABLED_ENV, "1")
    monkeypatch.setenv(service.BEDROCK_ORGANIZATION_ENV, str(ORG))


async def _absent(db: Any, organization_id: uuid.UUID) -> tuple[None, str]:
    return None, "profile_absent"


def _spec() -> SimpleNamespace:
    return SimpleNamespace(
        provider="bedrock",
        model="synthetic-model-id",
        label="Synthetic Bedrock",
        profile_id=uuid.uuid4(),
    )


async def test_bedrock_is_default_off_and_falls_back(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    monkeypatch.delenv(service.BEDROCK_ENABLED_ENV, raising=False)
    monkeypatch.delenv(service.BEDROCK_ORGANIZATION_ENV, raising=False)

    status = service.bedrock_status()
    assert status["enabled"] is False
    assert status["organization_pinned"] is False
    assert status["live_profile_verified"] is False

    answer = await service.bedrock_draft(_request(), _ctx())
    assert answer.state == "draft"
    assert answer.persisted is False
    assert answer.commits_nothing is True
    assert answer.data["mode"] == "synthetic_fallback"
    assert answer.data["fallback_reason"] == "bedrock_disabled"
    assert answer.data["owner_sign_off_required"] is True
    assert answer.data["provenance"]["model"] is None
    # The caller's task text is never echoed in a fallback.
    assert MARKER not in answer.data["draft"]


async def test_unpinned_and_mismatched_organizations_never_call_a_model(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    monkeypatch.setenv(service.BEDROCK_ENABLED_ENV, "1")
    monkeypatch.delenv(service.BEDROCK_ORGANIZATION_ENV, raising=False)
    called = False

    async def resolver(db: Any, organization_id: uuid.UUID) -> tuple[Any, None]:
        nonlocal called
        called = True
        return _spec(), None

    answer = await service.bedrock_draft(_request(), _ctx(), spec_resolver=resolver)
    assert answer.data["fallback_reason"] == "organization_not_pinned"

    monkeypatch.setenv(service.BEDROCK_ORGANIZATION_ENV, str(ORG))
    answer = await service.bedrock_draft(_request(), _ctx(uuid.uuid4()), spec_resolver=resolver)
    assert answer.data["fallback_reason"] == "organization_mismatch"
    assert called is False


async def test_absent_profile_is_a_graceful_fallback(monkeypatch: pytest.MonkeyPatch):
    _enable(monkeypatch)
    answer = await service.bedrock_draft(_request(), _ctx(), spec_resolver=_absent)
    assert answer.data["mode"] == "synthetic_fallback"
    assert answer.data["fallback_reason"] == "profile_absent"
    assert answer.data["provenance"]["prompt_sha256"]


async def test_model_draft_carries_provenance_and_stays_draft(
    monkeypatch: pytest.MonkeyPatch,
):
    _enable(monkeypatch)
    monkeypatch.setenv("AWS_REGION", "synthetic-region-1")
    spec = _spec()
    prompts: list[str] = []

    async def resolver(db: Any, organization_id: uuid.UUID) -> tuple[Any, None]:
        assert organization_id == ORG
        return spec, None

    async def runner(resolved: Any, prompt: str) -> str:
        assert resolved is spec
        prompts.append(prompt)
        return "Draft brief. Assumption flagged; owner sign-off required."

    answer = await service.bedrock_draft(
        _request(), _ctx(), spec_resolver=resolver, model_runner=runner
    )
    assert answer.data["mode"] == "bedrock"
    assert answer.data["fallback_reason"] is None
    assert answer.data["owner_sign_off_required"] is True
    provenance = answer.data["provenance"]
    assert provenance["source"] == "model"
    assert provenance["provider"] == "bedrock"
    assert provenance["model"] == "synthetic-model-id"
    assert provenance["profile_id"] == str(spec.profile_id)
    assert provenance["profile_label"] == "Synthetic Bedrock"
    assert provenance["region"] == "synthetic-region-1"
    assert provenance["prompt_sha256"] != provenance["output_sha256"]
    assert "synthetic only" in prompts[0]


async def test_model_error_falls_back_without_vendor_text(monkeypatch: pytest.MonkeyPatch):
    _enable(monkeypatch)

    async def resolver(db: Any, organization_id: uuid.UUID) -> tuple[Any, None]:
        return _spec(), None

    async def runner(resolved: Any, prompt: str) -> str:
        raise RuntimeError(f"vendor quoted the prompt: {MARKER}")

    answer = await service.bedrock_draft(
        _request(), _ctx(), spec_resolver=resolver, model_runner=runner
    )
    assert answer.data["mode"] == "synthetic_fallback"
    assert answer.data["fallback_reason"] == "model_error:RuntimeError"
    assert MARKER not in str(answer.data)


async def test_unknown_module_and_disabled_api_refuse(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(service.ENABLED_ENV, raising=False)
    with pytest.raises(Exception) as disabled:
        await service.bedrock_draft(_request(), _ctx())
    assert service.ENABLED_ENV in str(disabled.value)

    monkeypatch.setenv(service.ENABLED_ENV, "1")
    with pytest.raises(ValidationError):
        await service.bedrock_draft(_request(module="not_a_module"), _ctx())
