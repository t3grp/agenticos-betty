"""Artifact views: every Phase 3 module output as a named draft artifact.

Pure-registry checks plus the wire contract through the app: the
catalog covers exactly the service MODULES registry, an artifact view
is labelled synthetic/draft/commits-nothing with its sign-off roles,
payroll columns are refused at any depth, and the routes stay behind
`betty:view` and the default-off flag.
"""

import importlib.util
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.api import deps
from app.betty_phase3.phase3_artifacts import (
    ARTIFACT_SPECS,
    OWNER_ROLES,
    artifact_catalog,
    build_artifact,
    content_hash,
    forbidden_columns_in,
)
from app.core.config import settings
from app.core.permissions import AuthContext, OrgRoleName
from app.main import app
from app.services.betty_phase3 import ENABLED_ENV, MODULES

pytestmark = [pytest.mark.anyio, pytest.mark.security]

OpenClient = Callable[[], AbstractAsyncContextManager[AsyncClient]]


def _client_for(role: str) -> Iterator[OpenClient]:
    context = AuthContext(user_id=uuid.uuid4(), organization_id=uuid.uuid4(), role=role)
    app.dependency_overrides[deps.get_auth_context] = lambda: context

    @asynccontextmanager
    async def open_client() -> AsyncIterator[AsyncClient]:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as opened:
            yield opened

    yield open_client
    app.dependency_overrides.clear()


def _url(tail: str) -> str:
    return f"{settings.API_V1_STR}/betty/phase3{tail}"


def test_catalog_covers_exactly_the_module_registry():
    assert set(ARTIFACT_SPECS) == set(MODULES)
    assert len(artifact_catalog()) == len(MODULES) == 25
    for spec in ARTIFACT_SPECS.values():
        assert spec.owner_role in OWNER_ROLES
        assert set(spec.required_roles) <= set(OWNER_ROLES)
        assert spec.title and spec.kind


def test_build_artifact_names_hashes_and_sections():
    payload = {"queue": [{"kind": "atp_sign_off"}], "decision_log": []}
    artifact = build_artifact("atp_signoff", payload)
    assert artifact["kind"] == "sign_off_queue"
    assert artifact["state"] == "draft"
    assert artifact["synthetic"] is True
    assert artifact["commits_nothing"] is True
    assert artifact["content_hash"] == content_hash(payload)
    assert artifact["artifact_id"].startswith("atp_signoff:")
    assert artifact["sign_off"]["state"] == "pending"
    assert artifact["sign_off"]["required_roles"] == [
        "rp_lead",
        "engine_lead",
        "tsc_finance",
        "cg_lead",
    ]
    assert {section["name"] for section in artifact["sections"]} == {
        "queue",
        "decision_log",
    }


def test_payroll_columns_refused_at_any_depth():
    assert forbidden_columns_in({"rows": [{"Salary": 1}]}) == ["salary"]
    with pytest.raises(ValueError, match="refused"):
        build_artifact("orchestrator", {"nested": [{"person_name": "x"}]})
    with pytest.raises(ValueError, match="unknown"):
        build_artifact("not_a_module", {})


@pytest.mark.parametrize(
    "key",
    [
        "base_salary",
        "grossPay",
        "pay_rate",
        "hourlyWage",
        "bonus_pool",
        "Compensation Band",
        "income",
        "annual_income",
        "NRIC",
        "nric_no",
        "SSN",
        "passportNo",
        "DOB",
        "date_of_birth",
        "contact_email",
        "email_address",
        "mobilePhone",
        "mobile_no",
        "home_address",
        "address",
        "Employee Name",
        "full_name",
        "firstName",
        "surname",
        "owner_name",
        "contact_name",
    ],
)
def test_payroll_and_person_patterns_refused_at_any_depth(key: str):
    assert forbidden_columns_in({"a": [{"b": {key: 1}}]}) == [key.strip().lower()]
    with pytest.raises(ValueError, match="refused"):
        build_artifact("orchestrator", {"outer": [{"inner": {key: "x"}}]})


@pytest.mark.parametrize(
    "key",
    [
        "enrichment",
        "compensating_controls",
        "ip_address",
        "IPAddress",
        "memory_address",
        "company",
        "competency",
        "composite_key",
        "comp_or_person_data",
        "payload",
        "classname",
        "skill_name",
        "account_name",
        "filename",
        "approver_named",
        "owner_role",
        "owner",
        "mobile_app",
    ],
)
def test_ordinary_field_names_are_not_refused(key: str):
    assert forbidden_columns_in({"a": [{key: 1}]}) == []
    assert build_artifact("orchestrator", {key: 1})["slug"] == "orchestrator"


@pytest.mark.parametrize(
    "key",
    [
        "eMail",
        "e-mail",
        "bonuses",
        "nric1",
        "contact_no",
        "ctc",
        "reviewer_name",
        "approver_name",
        "user_name",
    ],
)
def test_phase3_issue_430_sensitive_field_examples_are_refused(key: str):
    assert forbidden_columns_in({"rows": [{key: "synthetic"}]}) == [key.lower()]


@pytest.mark.parametrize("key", ["net_income", "email_template", "phone_system", "wage_gap_report"])
def test_phase3_issue_430_valid_report_fields_are_not_refused(key: str):
    assert forbidden_columns_in({key: "ordinary synthetic output"}) == []
    assert (
        build_artifact("orchestrator", {key: "ordinary synthetic output"})["slug"] == "orchestrator"
    )


def test_phase3_field_guard_does_not_scan_values():
    # Value scanning is outside this synthetic-only schema guard's boundary.
    assert forbidden_columns_in({"summary": "salary email phone nric"}) == []


async def test_artifact_routes_refuse_until_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.ADMIN):
        async with open_client() as http:
            response = await http.get(_url("/artifacts"))
    assert response.status_code == 503


async def test_member_without_betty_view_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.MEMBER):
        async with open_client() as http:
            response = await http.get(_url("/artifacts/atp_signoff"))
    assert response.status_code == 403


@pytest.mark.skipif(
    importlib.util.find_spec(MODULES["atp_signoff"][0]) is None,
    reason="atp_signoff module not merged yet",
)
async def test_sign_off_queue_artifact_view(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            catalog = await http.get(_url("/artifacts"))
            view = await http.get(_url("/artifacts/atp_signoff"))
            unknown = await http.get(_url("/artifacts/not_a_module"))
    assert catalog.status_code == 200
    assert len(catalog.json()["data"]["artifacts"]) == 25
    assert view.status_code == 200
    body = view.json()
    assert body["synthetic"] is True
    assert body["persisted"] is False
    assert body["commits_nothing"] is True
    artifact = body["data"]["artifact"]
    assert artifact["title"] == "ATP sign-off queue"
    assert artifact["body"]["queue"]
    assert unknown.status_code == 422
