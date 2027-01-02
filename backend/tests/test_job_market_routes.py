"""The job market routes: permissions, filters, and how service errors reach the caller."""

from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.api.deps import get_auth_context, get_job_market_service
from app.core.exceptions import ConfigurationError, ConflictError, NotFoundError
from app.core.permissions import AuthContext, OrgRoleName
from app.main import app
from app.services.job_market.sources import SOURCES

pytestmark = pytest.mark.anyio

BASE = "/api/v1/job-market"
NOW = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)
RUN_ID = uuid4()
USER_ID = uuid4()


def _ctx(role: OrgRoleName = OrgRoleName.OPERATOR) -> AuthContext:
    return AuthContext(user_id=USER_ID, organization_id=uuid4(), role=role)


def _run_row() -> SimpleNamespace:
    return SimpleNamespace(
        id=RUN_ID,
        source="glassdoor",
        status="queued",
        requested_by_user_id=USER_ID,
        started_at=None,
        finished_at=None,
        pages_fetched=0,
        postings_found=0,
        postings_saved=0,
        error=None,
        created_at=NOW,
    )


def _posting_row() -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        source="glassdoor",
        source_job_id="1010114198226",
        url="https://www.glassdoor.sg/job-listing/x.htm?jl=1010114198226",
        title="R&D Process Engineer (Thin Film)",
        company="Applied Materials",
        location="Singapore",
        country_code="SG",
        salary_min=Decimal("83000.00"),
        salary_max=Decimal("100000.00"),
        currency="SGD",
        employment_type=None,
        posted_at=NOW,
        description=None,
        first_seen_at=NOW,
        last_seen_at=NOW,
    )


@pytest.fixture
def service() -> AsyncMock:
    mock = AsyncMock()
    mock.sources.return_value = [
        SimpleNamespace(
            definition=SOURCES["glassdoor"],
            enabled=True,
            configured=True,
            active_run_id=None,
        ),
        SimpleNamespace(
            definition=SOURCES["linkedin"],
            enabled=False,
            configured=False,
            active_run_id=RUN_ID,
        ),
    ]
    mock.list_postings.return_value = ([_posting_row()], 1)
    mock.list_runs.return_value = ([_run_row()], 1)
    mock.get_run.return_value = _run_row()
    mock.request_run.return_value = _run_row()
    app.dependency_overrides[get_auth_context] = _ctx
    app.dependency_overrides[get_job_market_service] = lambda: mock
    return mock


class TestReading:
    async def test_sources_report_configuration_and_active_runs(self, client, service):
        result = await client.get(f"{BASE}/sources")
        assert result.status_code == 200
        assert result.json() == [
            {
                "key": "glassdoor",
                "label": "Glassdoor",
                "listing_url": SOURCES["glassdoor"].listing_url,
                "enabled": True,
                "configured": True,
                "active_run_id": None,
            },
            {
                "key": "linkedin",
                "label": "LinkedIn",
                "listing_url": SOURCES["linkedin"].listing_url,
                "enabled": False,
                "configured": False,
                "active_run_id": str(RUN_ID),
            },
        ]
        service.sources.assert_awaited_once_with()

    async def test_postings_forward_every_filter(self, client, service):
        result = await client.get(
            f"{BASE}/postings",
            params={"source": "glassdoor", "company": "acme", "limit": 10, "offset": 5},
        )
        assert result.status_code == 200
        service.list_postings.assert_awaited_once_with(
            source="glassdoor", company="acme", limit=10, offset=5
        )
        body = result.json()
        assert body["total"] == 1
        item = body["items"][0]
        assert item["title"] == "R&D Process Engineer (Thin Film)"
        assert item["company"] == "Applied Materials"
        assert float(item["salary_min"]) == 83000.0
        assert float(item["salary_max"]) == 100000.0
        assert item["currency"] == "SGD"
        assert item["country_code"] == "SG"
        assert item["source_job_id"] == "1010114198226"

    async def test_postings_default_to_the_first_fifty(self, client, service):
        result = await client.get(f"{BASE}/postings")
        assert result.status_code == 200
        service.list_postings.assert_awaited_once_with(
            source=None, company=None, limit=50, offset=0
        )

    @pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 201}, {"offset": -1}])
    async def test_postings_reject_out_of_range_paging(self, client, service, params):
        result = await client.get(f"{BASE}/postings", params=params)
        assert result.status_code == 422
        service.list_postings.assert_not_awaited()

    async def test_runs_list_and_single_read(self, client, service):
        listed = await client.get(f"{BASE}/runs", params={"source": "linkedin", "limit": 3})
        assert listed.status_code == 200
        service.list_runs.assert_awaited_once_with(source="linkedin", limit=3)
        assert listed.json()["total"] == 1
        assert listed.json()["items"][0]["id"] == str(RUN_ID)

        single = await client.get(f"{BASE}/runs/{RUN_ID}")
        assert single.status_code == 200
        assert single.json()["status"] == "queued"
        assert single.json()["postings_saved"] == 0
        service.get_run.assert_awaited_once_with(RUN_ID)

    async def test_runs_default_filters(self, client, service):
        result = await client.get(f"{BASE}/runs")
        assert result.status_code == 200
        service.list_runs.assert_awaited_once_with(source=None, limit=50)

    async def test_unknown_source_filter_is_a_bad_request(self, client, service):
        service.list_postings.side_effect = ConflictError(
            "unknown", code="JOB_MARKET_UNKNOWN_SOURCE"
        )
        result = await client.get(f"{BASE}/postings", params={"source": "indeed"})
        assert result.status_code == 409
        assert result.json()["error"]["code"] == "JOB_MARKET_UNKNOWN_SOURCE"

    async def test_a_missing_run_is_not_found(self, client, service):
        service.get_run.side_effect = NotFoundError("Job market run not found")
        result = await client.get(f"{BASE}/runs/{RUN_ID}")
        assert result.status_code == 404
        assert result.json()["error"]["message"] == "Job market run not found"

    async def test_a_malformed_run_id_is_rejected(self, client, service):
        result = await client.get(f"{BASE}/runs/not-a-uuid")
        assert result.status_code == 422
        service.get_run.assert_not_awaited()


class TestStarting:
    async def test_operator_starts_a_run_for_themselves(self, client, service):
        result = await client.post(f"{BASE}/runs", json={"source": "glassdoor"})
        assert result.status_code == 201
        service.request_run.assert_awaited_once_with(
            source="glassdoor", requested_by_user_id=USER_ID
        )
        assert result.json()["id"] == str(RUN_ID)

    async def test_unknown_source_is_rejected_by_the_schema(self, client, service):
        result = await client.post(f"{BASE}/runs", json={"source": "indeed"})
        assert result.status_code == 422
        service.request_run.assert_not_awaited()

    async def test_extra_body_fields_are_rejected(self, client, service):
        result = await client.post(
            f"{BASE}/runs", json={"source": "glassdoor", "url": "https://evil.test"}
        )
        assert result.status_code == 422
        service.request_run.assert_not_awaited()

    async def test_an_in_flight_source_is_a_conflict(self, client, service):
        service.request_run.side_effect = ConflictError(
            "A collection is already queued or running for this job board.",
            code="JOB_MARKET_RUN_IN_FLIGHT",
            details={"run_id": str(RUN_ID), "source": "glassdoor"},
        )
        result = await client.post(f"{BASE}/runs", json={"source": "glassdoor"})
        assert result.status_code == 409
        error = result.json()["error"]
        assert error["code"] == "JOB_MARKET_RUN_IN_FLIGHT"
        assert error["details"]["run_id"] == str(RUN_ID)

    async def test_an_unconfigured_deployment_is_503_naming_the_setting(self, client, service):
        service.request_run.side_effect = ConfigurationError(
            "Job market extraction is off. Set JOB_MARKET_ENABLED=true"
        )
        result = await client.post(f"{BASE}/runs", json={"source": "glassdoor"})
        assert result.status_code == 503
        assert "JOB_MARKET_ENABLED" in result.json()["error"]["message"]


class TestPermissions:
    @pytest.mark.parametrize(
        ("role", "can_view", "can_run"),
        [
            (OrgRoleName.VIEWER, True, False),
            (OrgRoleName.MEMBER, True, False),
            (OrgRoleName.BUILDER, True, False),
            (OrgRoleName.OPERATOR, True, True),
            (OrgRoleName.ADMIN, True, True),
            (OrgRoleName.OWNER, True, True),
        ],
    )
    async def test_view_is_shared_and_run_is_narrower(
        self, client, service, role, can_view, can_run
    ):
        ctx = _ctx(role)
        app.dependency_overrides[get_auth_context] = lambda: ctx

        sources = await client.get(f"{BASE}/sources")
        assert sources.status_code == (200 if can_view else 403)
        for path in (f"{BASE}/postings", f"{BASE}/runs", f"{BASE}/runs/{RUN_ID}"):
            listed = await client.get(path)
            assert listed.status_code == (200 if can_view else 403)

        if not can_view:
            service.sources.assert_not_awaited()
            service.list_postings.assert_not_awaited()
            service.list_runs.assert_not_awaited()
            service.get_run.assert_not_awaited()

        started = await client.post(f"{BASE}/runs", json={"source": "glassdoor"})
        assert started.status_code == (201 if can_run else 403)
        if can_run:
            service.request_run.assert_awaited_once()
        else:
            service.request_run.assert_not_awaited()

    async def test_an_app_admin_may_run_regardless_of_role(self, client, service):
        ctx = replace(_ctx(OrgRoleName.BUILDER), is_app_admin=True)
        app.dependency_overrides[get_auth_context] = lambda: ctx
        result = await client.post(f"{BASE}/runs", json={"source": "glassdoor"})
        assert result.status_code == 201

    async def test_a_subjectless_context_is_refused_even_with_the_owner_role(self, client, service):
        ctx = AuthContext(
            user_id=None, organization_id=uuid4(), role=OrgRoleName.OWNER, is_app_admin=False
        )
        app.dependency_overrides[get_auth_context] = lambda: ctx
        assert (await client.get(f"{BASE}/sources")).status_code == 403
        assert (await client.post(f"{BASE}/runs", json={"source": "glassdoor"})).status_code == 403
        service.request_run.assert_not_awaited()
