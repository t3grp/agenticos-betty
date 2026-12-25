"""Synthetic imports must reconcile an entire feed before exposing any hashes."""

from dataclasses import replace
from datetime import UTC, datetime
from typing import TYPE_CHECKING

import pytest

from app.betty_phase3 import phase3_connectors_security_pack as pack

if TYPE_CHECKING:
    from app.betty_phase3.phase3_connector_feeds import Page, Receipt


@pytest.mark.parametrize("name", ["myscheduling", "mms", "atp"])
def test_preview_imports_each_source_into_the_spine(
    name: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.betty_phase3 import phase3_talent_spine_data_loading as spine
    from app.services import betty_phase3 as service

    monkeypatch.setenv(service.ENABLED_ENV, "1")
    preview = service.connectors_security_synthetic()
    assert preview.synthetic and preview.commits_nothing and not preview.persisted
    assert preview.data["routes"][name]["effective_transport"] == "file_extract"
    assert preview.data["routes"][name]["connector_enabled_by_this_call"] is False
    row = pack.synthetic_payloads()[name][0]
    assert preview.data["offline_imports"][name] == {
        "status": "RECONCILED",
        "rows_received": 1,
        "rows_quarantined": 0,
        "accepted_row_hashes": [spine.row_hash({key: str(value) for key, value in row.items()})],
    }


def _read(name: str, pages: list[Page | OSError], count: int = 1, total: float = 10) -> Receipt:
    from app.betty_phase3.phase3_connector_feeds import read_snapshot

    cursors = iter([None, "next"])

    def reader(route: str, cursor: str | None) -> Page:
        assert cursor == next(cursors)
        assert route == name
        page = pages.pop(0)
        if isinstance(page, OSError):
            raise page
        return page

    return read_snapshot(
        name,
        reader,
        snapshot="S",
        expected_rows=count,
        expected_total=total,
        loaded_at=datetime(2027, 1, 15, tzinfo=UTC),
        accounts={"ACC-001"},
        skills={"SK-01"},
    )


def test_complete_pages_are_reconciled_once() -> None:
    from app.betty_phase3.phase3_connector_feeds import Page

    row = pack.synthetic_payloads()["atp"][0]
    first = Page("atp", "S", [dict(row, atp_fte=0.1)], "next")
    last = Page("atp", "S", [dict(row, atp_line_id="ATP-002", atp_fte=0.2)])
    result = _read("atp", [first, last], 2, 0.3)
    assert result.status == "RECONCILED"
    assert len(set(result.accepted_row_hashes)) == 2


@pytest.mark.security
def test_disabled_route_never_calls_the_reader(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(pack.ROUTES, "atp", replace(pack.ROUTES["atp"], enabled=False))
    assert _read("atp", []).status == "FILE_EXTRACT_REQUIRED"


@pytest.mark.security
@pytest.mark.parametrize(
    ("name", "change", "status"),
    [
        ("atp", {"salary": 12}, "REJECTED"),
        ("atp", {"skill_name": {"email": "hidden"}}, "REJECTED"),
        ("atp", {"atp_fte": float("inf")}, "REJECTED"),
        ("atp", {"official_submission_flag": "yes"}, "REJECTED"),
        ("atp", {"atp_fte": 11}, "CONTROL_MISMATCH"),
        ("atp", {"skill_id": "UNKNOWN"}, "QUARANTINED"),
        ("mms", {"expected_revenue": 11}, "CONTROL_MISMATCH"),
        ("mms", {"probability": 1.1}, "QUARANTINED"),
        ("mms", {"extract_date": "2027-02-01"}, "QUARANTINED"),
        ("myscheduling", {"status": "missing"}, "QUARANTINED"),
        ("myscheduling", {"account_id": "UNKNOWN"}, "QUARANTINED"),
        ("myscheduling", {"rp": "UNKNOWN"}, "REJECTED"),
    ],
)
def test_bad_import_returns_no_rows_or_hashes(
    name: str, change: dict[str, object], status: str
) -> None:
    from app.betty_phase3.phase3_connector_feeds import Page

    row = pack.synthetic_payloads()[name][0] | change
    result = _read(name, [Page(name, "S", [row])], total=1 if name == "myscheduling" else 10)
    assert result.status == status
    assert not result.accepted_row_hashes
    assert result.rows_quarantined == int(status == "QUARANTINED")


@pytest.mark.security
@pytest.mark.parametrize(
    ("fault", "status"),
    [
        ("missing", "CONTROL_MISMATCH"),
        ("excess", "REJECTED"),
        ("duplicate", "REJECTED"),
        ("route", "REJECTED"),
        ("snapshot", "REJECTED"),
        ("loop", "REJECTED"),
        ("timeout", "READ_FAILED"),
        ("empty", "REJECTED"),
        ("limit", "BLOCKED"),
    ],
)
def test_incomplete_or_mixed_snapshot_discards_first_page(fault: str, status: str) -> None:
    from app.betty_phase3.phase3_connector_feeds import Page

    row = pack.synthetic_payloads()["atp"][0]
    first = Page("atp", "S", [row], "next")
    last = Page("atp", "S", [dict(row, atp_line_id="ATP-002")])
    pages: list[Page | OSError] = [first, last]
    count = 2
    if fault == "missing":
        pages = [replace(first, next_cursor=None)]
    elif fault == "excess":
        pages[1] = replace(last, rows=last.rows * 2)
    elif fault == "duplicate":
        pages[1] = replace(first, next_cursor=None)
    elif fault == "route":
        pages[1] = replace(last, route="mms")
    elif fault == "snapshot":
        pages[1] = replace(last, snapshot="other")
    elif fault == "loop":
        pages[1] = replace(last, next_cursor="next")
        count = 3
    elif fault == "timeout":
        pages[1] = TimeoutError("private detail")
    elif fault == "empty":
        pages[1] = replace(last, rows=[])
    elif fault == "limit":
        pages = []
        count = 501
    result = _read("atp", pages, count, 20)
    assert result.status == status
    assert not result.accepted_row_hashes
    assert "private detail" not in repr(result)


@pytest.mark.security
def test_approval_in_a_validation_request_cannot_start_a_feed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core.exceptions import ConfigurationError
    from app.services import betty_phase3 as service

    monkeypatch.delenv(service.ENABLED_ENV, raising=False)
    with pytest.raises(ConfigurationError):
        service.connectors_security_synthetic()
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    request = service.ConnectorsSecurityRequest(
        data_classification="synthetic", route="mms", connector_approved=True
    )
    result = service.connectors_security_validate(request)
    assert not result.data["connector_enabled_by_this_call"]
    assert "offline_imports" not in result.data


@pytest.mark.security
def test_file_only_route_never_calls_the_reader() -> None:
    with pytest.raises(ValueError, match="Unsupported connector feed"):
        _read("revenue", [])
