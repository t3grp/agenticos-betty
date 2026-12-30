"""Synthetic BEE v2 responses. No network, database or tenant fixtures."""

import hashlib
import json
from datetime import UTC, datetime, timedelta

import pytest

from app.services.betty_job_sources import project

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
    return json.dumps({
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
    }).encode()


def test_site_uses_one_month_without_falling_back_or_adding_history() -> None:
    raw = _export(_cell(count=None), _cell("2026-11"))
    report = project(raw, "SG", NOW)
    assert report.websites[0].model_dump() == {
        "site": "MyCareersFuture", "month": "2026-12", "count": None,
    }
    assert project(_export(), "SG", NOW).websites[0].month is None
    assert project(_export(_cell(count=5)), "SG", NOW).websites[0].count == 5
    assert project(raw, "SG", NOW + timedelta(days=1)).websites == []


@pytest.mark.parametrize("cells", [
    [_cell(count=4)],
    [_cell(), _cell()],
    [_cell(), _cell(count=None)],
    [_cell() | {"source": "TH:jobthai"}],
    [_cell() | {"share": "0.7500"}],
    [_cell() | {"title": "Synthetic"}],
    [_cell() | {"market": "TH"}],
])
def test_invalid_bucket_invalidates_entire_response(cells: list[dict[str, object]]) -> None:
    with pytest.raises(ValueError):
        project(_export(_cell("2026-10"), *cells), "SG", NOW)
