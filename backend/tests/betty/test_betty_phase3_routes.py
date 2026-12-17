"""The Betty Phase 3 synthetic routes, through the app: the wire contract.

Gate first: ``betty:view`` is owner/admin only, the API is default-off,
and every answer is labelled synthetic/draft/persisted-nothing. The
module-backed answers additionally need their draft PRs merged, so those
tests skip until the module is present rather than failing the suite
during the merge sequence.
"""

import importlib.util
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.api import deps
from app.core.config import settings
from app.core.permissions import AuthContext, OrgRoleName
from app.main import app
from app.services.betty_phase3 import ENABLED_ENV, MODULES

pytestmark = [pytest.mark.anyio, pytest.mark.security]

OpenClient = Callable[[], AbstractAsyncContextManager[AsyncClient]]


def _client_for(role: str, **context_kwargs: object) -> Iterator[OpenClient]:
    context = AuthContext(
        user_id=uuid.uuid4(),
        organization_id=uuid.uuid4(),
        role=role,
        **context_kwargs,  # type: ignore[arg-type]
    )
    app.dependency_overrides[deps.get_auth_context] = lambda: context

    @asynccontextmanager
    async def open_client() -> AsyncIterator[AsyncClient]:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as opened:
            yield opened

    yield open_client
    app.dependency_overrides.clear()


def _url(tail: str) -> str:
    return f"{settings.API_V1_STR}/betty/phase3{tail}"


def _merged(slug: str) -> bool:
    return importlib.util.find_spec(MODULES[slug][0]) is not None


async def test_status_answers_while_disabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url("/status"))
    assert response.status_code == 200
    body = response.json()
    assert body["synthetic"] is True
    assert body["persisted"] is False
    assert body["commits_nothing"] is True
    assert body["data"]["enabled"] is False
    assert body["data"]["modules"]["orchestrator"]["draft_pr"] == 390


async def test_member_without_betty_view_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.MEMBER):
        async with open_client() as http:
            response = await http.get(_url("/status"))
    assert response.status_code == 403


async def test_synthetic_routes_refuse_until_enabled(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.ADMIN):
        async with open_client() as http:
            response = await http.get(_url("/orchestrator/synthetic"))
    assert response.status_code == 503
    assert ENABLED_ENV in response.text


@pytest.mark.skipif(not _merged("orchestrator"), reason="PR #390 not merged yet")
async def test_orchestrator_synthetic_is_a_labelled_draft(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url("/orchestrator/synthetic"))
    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "draft"
    assert body["data"]["brief"]["state"] == "draft"
    assert body["data"]["brief"]["affordability_placeholder"] is True


@pytest.mark.skipif(
    not _merged("talent_spine_data_loading"), reason="PR #389 not merged yet"
)
async def test_spine_load_never_echoes_rows(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    marker = "synthetic-row-marker"
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/spine/load"),
                json={
                    "data_classification": "synthetic",
                    "kind": "ap27",
                    "known_accounts": ["ACCT-SYN-1"],
                    "rows": [
                        {
                            "account_id": "ACCT-SYN-1",
                            "account_name": marker,
                            "rp": "SAP",
                            "cg_lead": "owner_role",
                            "month": "2027-02",
                            "ap27_revenue": "1000000",
                            "ambition_headcount": "10",
                            "strategic_initiative_flag": "true",
                            "extract_date": "2027-01-08",
                        }
                    ],
                },
            )
    assert response.status_code == 200
    assert marker not in response.text
    assert response.json()["data"]["rows_accepted"] == 1


async def test_unlabelled_input_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/spine/load"), json={"kind": "ap27", "rows": []}
            )
    assert response.status_code == 422


@pytest.mark.skipif(not _merged("atp_signoff"), reason="PR #408 not merged yet")
async def test_sign_off_preview_persists_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/sign-off-queue/preview-decision"),
                json={
                    "data_classification": "synthetic",
                    "role": "rp_lead",
                    "decision": "approve",
                    "rationale": "synthetic review",
                },
            )
    assert response.status_code == 200
    body = response.json()
    assert body["persisted"] is False
    assert body["data"]["preview"] is True
    assert body["data"]["resulting_state"] == "IN_REVIEW"


@pytest.mark.skipif(not _merged("atp_signoff"), reason="PR #408 not merged yet")
async def test_api_key_cannot_preview_sign_off(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER, api_key_id=uuid.uuid4()):
        async with open_client() as http:
            response = await http.post(
                _url("/sign-off-queue/preview-decision"),
                json={
                    "data_classification": "synthetic",
                    "role": "rp_lead",
                    "decision": "approve",
                },
            )
    assert response.status_code == 403
