"""Synthetic BEE v2 responses. No network, database or tenant fixtures."""

import asyncio
import hashlib
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.services import betty_job_sources as job_sources
from app.services.betty_job_sources import WebsiteReport, project

NOW = datetime(2026, 12, 31, tzinfo=UTC)


def _cell(month: str = "2026-12", count: int | None = 6) -> dict[str, object]:
    return {
        "market": "SG",
        "source": "mycareersfuture",
        "as_of_month": month,
        "dimension": "unclassified" if count is not None else "withheld",
        "count": count,
        "share": "1.0000" if count is not None else None,
    }


def _export(*cells: dict[str, object]) -> bytes:
    payload = json.dumps(cells, sort_keys=True, separators=(",", ":")).encode()
    return json.dumps(
        {
            "schema_version": "2.1.0",
            "policy_version": "1",
            "market": "SG",
            "dataset": "job_counts",
            "dimension_name": "role_family",
            "suppression_threshold": 5,
            "export_id": "00000000-0000-4000-8000-000000000001",
            "permission_revision": "a" * 64,
            "revision": hashlib.sha256(payload).hexdigest(),
            "exported_at": NOW.isoformat(),
            "export_age_seconds": 0,
            "max_export_age_seconds": 172800,
            "rows": cells,
        }
    ).encode()


def test_site_uses_one_month_without_falling_back_or_adding_history() -> None:
    raw = _export(_cell(count=None), _cell("2026-11"))
    report = project(raw, "SG", NOW)
    assert report.websites[0].model_dump() == {
        "site": "MyCareersFuture",
        "month": "2026-12",
        "count": None,
    }
    assert project(_export(), "SG", NOW).websites[0].month is None
    assert project(_export(_cell(count=5)), "SG", NOW).websites[0].count == 5
    assert project(raw, "SG", NOW + timedelta(days=1)).websites == []


def test_unsupported_groups_do_not_hide_a_current_result() -> None:
    raw = _export(
        _cell("unknown"),
        _cell() | {"source": "SG:newsite", "dimension": "future"},
        _cell() | {"source": "unknown"},
        _cell("2026-11") | {"dimension": "future"},
        _cell(count=7),
    )
    report = project(raw, "SG", NOW)
    assert [site.model_dump() for site in report.websites] == [
        {"site": "MyCareersFuture", "month": "2026-12", "count": 7},
    ]
    with pytest.raises(ValueError):
        project(raw.replace(b"newsite", b"changed"), "SG", NOW)


def test_new_label_skips_entire_month_without_reusing_prior_total() -> None:
    raw = _export(
        _cell("2026-11"),
        _cell() | {"share": "0.5000"},
        _cell() | {"dimension": "future", "share": "0.5000"},
    )
    report = project(raw, "SG", NOW)
    assert report.state == "ready"
    assert report.websites[0].month is None
    assert report.websites[0].count is None


@pytest.mark.parametrize(
    "cells",
    [
        [_cell("unknown", count=4)],
        [_cell(count=4) | {"source": "newsite"}],
        [_cell(count=4) | {"dimension": "future"}],
        [_cell("2026-13")],
        [_cell("2027-01")],
        [_cell() | {"dimension": ""}],
        [_cell(count=4)],
        [_cell(), _cell()],
        [_cell(), _cell(count=None)],
        [_cell() | {"source": "TH:jobthai"}],
        [_cell() | {"share": "0.7500"}],
        [_cell() | {"title": "Synthetic"}],
        [_cell() | {"market": "TH"}],
    ],
)
def test_invalid_bucket_invalidates_entire_response(cells: list[dict[str, object]]) -> None:
    with pytest.raises(ValueError):
        project(_export(_cell("2026-10"), *cells), "SG", NOW)


@pytest.mark.security
@pytest.mark.anyio
async def test_simultaneous_viewers_share_a_request_only_within_one_tenant(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []
    release = asyncio.Event()

    async def fetch(market: str) -> WebsiteReport:
        calls.append(market)
        await release.wait()
        return WebsiteReport(state="unavailable")

    async def get_org(_db: object, _org: object) -> SimpleNamespace:
        return SimpleNamespace(is_personal=False)

    def viewer(org: object, *, allowed: bool = True) -> SimpleNamespace:
        return SimpleNamespace(organization_id=org, key_scopes=None, has_at=lambda *_: allowed)

    monkeypatch.setattr(job_sources, "_fetch", fetch)
    monkeypatch.setattr(job_sources.organization_repo, "get_by_id", get_org)
    monkeypatch.setenv("BETTY_BEE_JOB_COUNTS_ENABLED", "1")
    first, second = uuid4(), uuid4()

    def read(org: object, market: str, **who: bool) -> asyncio.Task[WebsiteReport]:
        monkeypatch.setenv("BETTY_BEE_ORGANIZATION_ID", str(org))
        return asyncio.create_task(job_sources.read_websites(None, viewer(org, **who), market))

    leaver = read(first, "SG")
    await asyncio.sleep(0.01)
    stayer, other_market = read(first, "SG"), read(first, "TH")
    refused = read(first, "SG", allowed=False)
    await asyncio.sleep(0.01)
    other_tenant = read(second, "SG")
    await asyncio.sleep(0.01)
    leaver.cancel()
    await asyncio.sleep(0.01)
    assert calls == ["SG", "TH", "SG"]
    assert (await refused).state == "off"
    release.set()
    reports = await asyncio.gather(stayer, other_market, other_tenant)
    assert [report.state for report in reports] == ["unavailable"] * 3
    await asyncio.sleep(0)
    assert job_sources._inflight == {}
