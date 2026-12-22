"""The Betty Phase 3 synthetic routes, through the app: the wire contract.

Gate first: `betty:view` is owner/admin only, the API is default-off,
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
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as opened:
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


@pytest.mark.skipif(not _merged("talent_spine_data_loading"), reason="PR #389 not merged yet")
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
            response = await http.post(_url("/spine/load"), json={"kind": "ap27", "rows": []})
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


# Integration-2 modules (#396, #400-#407, #409-#411)

INTEGRATION2_SYNTHETIC = [
    ("deployment_aws", "/deployment-aws/synthetic"),
    ("pilot_support_rp_review", "/pilot-support/synthetic"),
    ("scheduled_refresh_analytical", "/scheduled-refresh/synthetic"),
    ("reconciliation_testing_rules", "/reconciliation-testing/synthetic"),
    ("scale_out_plan", "/scale-out/synthetic"),
    ("care_maintenance_hooks", "/care-hooks/synthetic"),
    ("agent_tuning", "/agent-tuning/synthetic"),
    ("production_uat_handover", "/production-uat/synthetic"),
    ("connectors_security_pack", "/connectors-security/synthetic"),
    ("quarterly_5b_execution_views", "/quarterly-5b/synthetic"),
    ("security_review", "/security-review/synthetic"),
    ("learning_loop", "/learning-loop/synthetic"),
]


async def test_status_lists_integration2_modules(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url("/status"))
    modules = response.json()["data"]["modules"]
    for slug, _tail in INTEGRATION2_SYNTHETIC:
        assert slug in modules, slug
    assert modules["deployment_aws"]["draft_pr"] == 396
    assert modules["learning_loop"]["draft_pr"] == 411


@pytest.mark.parametrize(("slug", "tail"), INTEGRATION2_SYNTHETIC)
async def test_integration2_synthetic_is_labelled_draft(
    slug: str, tail: str, monkeypatch: pytest.MonkeyPatch
):
    if not _merged(slug):
        pytest.skip(f"module {slug} not merged yet")
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url(tail))
    assert response.status_code == 200, tail
    body = response.json()
    assert body["synthetic"] is True
    assert body["state"] == "draft"
    assert body["persisted"] is False
    assert body["commits_nothing"] is True
    assert body["source_modules"] == [slug]


async def test_integration2_routes_refuse_until_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.ADMIN):
        async with open_client() as http:
            response = await http.get(_url("/care-hooks/synthetic"))
    assert response.status_code == 503
    assert ENABLED_ENV in response.text


@pytest.mark.skipif(not _merged("care_maintenance_hooks"), reason="PR #404 not merged yet")
async def test_care_hooks_block_without_auto_commit(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/care-hooks/evaluate"),
                json={
                    "data_classification": "synthetic",
                    "extract_age_days": 40,
                    "provenance_complete_pct": 98.0,
                },
            )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["cycle_decision"]["publish_brief"] is False
    assert data["cycle_decision"]["auto_commit"] is False
    assert data["cycle_decision"]["auto_fix"] is False
    assert all(alert["owner_role"] for alert in data["alerts"])


@pytest.mark.skipif(not _merged("pilot_support_rp_review"), reason="PR #400 not merged yet")
async def test_pilot_draft_brief_commits_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/pilot-support/draft-brief"),
                json={
                    "data_classification": "synthetic",
                    "rp": "SAP",
                    "ambition": [
                        {
                            "account_id": "ACCT-SYN-001",
                            "skill_id": "SKILL-SYN-CORE",
                            "month": "2027-02",
                            "demand_fte": 40.0,
                        }
                    ],
                    "atp": [
                        {
                            "atp_line_id": "ATP-SYN-1",
                            "skill_id": "SKILL-SYN-CORE",
                            "month": "2027-02",
                            "atp_fte": 38.0,
                        }
                    ],
                },
            )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["brief"]["state"] == "DRAFT"
    assert data["brief"]["commitment"] is None
    assert data["cycle_state"] == "in_review"
    assert data["owner_sign_off_required"] is True


@pytest.mark.skipif(not _merged("scheduled_refresh_analytical"), reason="PR #401 not merged yet")
async def test_agent_cannot_claim_refresh_override(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/scheduled-refresh/preview"),
                json={
                    "data_classification": "synthetic",
                    "rows": [{"id": "L1", "rp": "RP-A", "month": "2027-01", "fte": 1.0}],
                    "variance_pct": 9.0,
                    "override": {"owner": "agent:planner", "rationale": "synthetic"},
                },
            )
    assert response.status_code == 403


@pytest.mark.skipif(not _merged("security_review"), reason="PR #410 not merged yet")
async def test_security_review_never_echoes_record_fields(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    marker = "synthetic-record-marker"
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/security-review/review"),
                json={
                    "data_classification": "synthetic",
                    "records": [
                        {
                            "entity": "open_role",
                            "fields": {
                                "role_id": marker,
                                "rp": "SAP",
                                "skill_id": "SK-01",
                                "salary": 1,
                            },
                            "source_system": "synthetic",
                            "extract_date": "2027-01-08",
                            "owner_role": "TP&O",
                        }
                    ],
                },
            )
    assert response.status_code == 200
    assert marker not in response.text
    data = response.json()["data"]
    assert data["gate"] == "HOLD"
    assert any(f["control"] == "SEC-01" for f in data["findings"])


@pytest.mark.skipif(not _merged("learning_loop"), reason="PR #411 not merged yet")
async def test_learning_proposals_stay_proposed(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/learning-loop/preview"),
                json={
                    "data_classification": "synthetic",
                    "outcomes": [
                        {
                            "spine_ref": "SAP/SKILL-SYN-DATA/2027-02",
                            "cycle": "2027-02",
                            "forecast_fte": 24.0,
                            "actual_fte": 19.0,
                            "attribution": "rule_misfire",
                        }
                    ],
                },
            )
    assert response.status_code == 200
    proposals = response.json()["data"]["proposals"]
    assert proposals
    assert all(p["state"] == "proposed" for p in proposals)
    assert all(p["applied_version"] is None for p in proposals)


@pytest.mark.skipif(not _merged("agent_tuning"), reason="PR #405 not merged yet")
async def test_agent_tuning_evaluate_promotes_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/agent-tuning/evaluate"),
                json={
                    "data_classification": "synthetic",
                    "agent": "Affordability",
                    "version": 2,
                    "thresholds": {"round_totals": True},
                },
            )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["scores"]["gate_pass"] is False
    assert data["promotion_preview"]["promoted"] is False
    assert data["promotion_preview"]["owner_sign_off_required"] is True


async def test_core_synthetic_refuses_until_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.ADMIN):
        async with open_client() as http:
            response = await http.get(_url("/core/synthetic"))
    assert response.status_code == 503
    assert ENABLED_ENV in response.text


async def test_core_synthetic_member_without_betty_view_is_refused(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.MEMBER):
        async with open_client() as http:
            response = await http.get(_url("/core/synthetic"))
    assert response.status_code == 403


@pytest.mark.skipif(not _merged("talent_spine_data_loading"), reason="core modules not merged yet")
async def test_core_synthetic_wires_all_seven_core_views(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url("/core/synthetic"))
    assert response.status_code == 200
    body = response.json()
    assert body["synthetic"] is True
    assert body["state"] == "draft"
    assert body["persisted"] is False
    assert body["commits_nothing"] is True
    data = body["data"]
    assert data["dataSource"] == {
        "type": "synthetic",
        "origin": "backend",
        "label": "Synthetic backend payload — Phase 3 modules, default-off flag on",
    }
    # Spine rows come from the join-key synthetic run, planted mismatch
    # visible as unmatched, never dropped or force-matched.
    assert [row["joinState"] for row in data["spine"]] == [
        "matched",
        "unmatched",
        "matched",
    ]
    assert all(row["bookedFte"] is None for row in data["spine"])
    assert data["loadReport"]["received"] == (
        data["loadReport"]["accepted"] + data["loadReport"]["quarantined"]
    )
    # The three reconciliations, exactly once each, totals consistent
    # with the module summaries the per-module route exposes.
    assert sorted(row["id"] for row in data["reconciliations"]) == [
        "ambitionToRp",
        "capabilityToRp",
        "revenueToAtp",
    ]
    ambition = next(row for row in data["reconciliations"] if row["id"] == "ambitionToRp")
    assert ambition["leftFte"] == 22.0
    assert ambition["rightFte"] == 18.0
    assert ambition["unmatchedFte"] == 4.0
    # Affordability: the RP with a revenue line is real, the known RP
    # without one is the module's flagged placeholder with no invented
    # ambition or growth.
    by_rp = {row["rp"]: row for row in data["affordability"]}
    assert by_rp["RP-A"]["placeholder"] is False
    assert by_rp["RP-B"]["placeholder"] is True
    assert by_rp["RP-B"]["ambitionFte"] is None
    assert by_rp["RP-B"]["revenueGrowthPct"] is None
    # Routing covers every channel outcome once, briefs every audience,
    # and the sign-off queue carries the in-review submission.
    assert sorted(row["channel"] for row in data["routing"]) == [
        "contractor",
        "externalHire",
        "internal",
        "reskill",
        "unrouted",
    ]
    assert sorted(row["audience"] for row in data["briefs"]) == [
        "cgLeads",
        "engineLeads",
        "planningLead",
        "rpLeads",
        "scouts",
        "tscFinance",
    ]
    assert all(row["state"] == "draft" for row in data["briefs"])
    assert data["signOffQueue"][0]["state"] == "inReview"
    assert data["signOffQueue"][0]["missingRoles"] == [
        "rpLead",
        "engineLead",
        "tscFinance",
    ]
    assert sorted(row["agent"] for row in data["agents"]) == [
        "affordability",
        "briefs",
        "channelRouting",
        "orchestrator",
        "reconciliation",
        "talentPlanning",
    ]
