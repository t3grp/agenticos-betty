"""The BEE research chain's pure steps, on synthetic count-bearing fixtures.

A macro observation with no integer `n` is withheld by the guard, reported as `missing_count`, and
yields no finding. A brief that loses its citation list is refused, never published uncited.
Fixtures are synthetic: the source is example.test and no real names appear.
"""

import uuid
from typing import Any

import pytest

from app.services import betty_research as research
from app.services import betty_research_guard as guard

SHA = "a" * 64


@pytest.fixture(autouse=True)
def _hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.SOURCE_HOSTS_ENV, "example.test")


def _row(**overrides: Any) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": uuid.uuid4().hex,
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": SHA,
        "country": "SG",
        "metric": "synthetic postings",
        "raw_value": 12,
        "n": 12,
        "unit": "count",
    }
    row.update(overrides)
    return row


def _macro() -> dict[str, object]:
    row = _row(raw_value=12.5, unit="percent")
    del row["n"]
    return row


def test_a_macro_row_is_withheld_as_missing_count_and_yields_no_finding() -> None:
    release = research.release_observations([_macro()])

    assert release.rows[0]["figure_status"] == "withheld"
    assert release.withheld == {"missing_count": 1}
    assert research.analyse(release.rows) == []


def test_a_small_count_is_withheld_as_small_count() -> None:
    release = research.release_observations([_row(raw_value=3, n=3)])

    assert release.withheld == {"small_count": 1}
    assert research.analyse(release.rows) == []


def test_a_row_quoting_a_quantity_in_its_metric_is_blocked_and_dropped() -> None:
    release = research.release_observations([_row(metric="12 synthetic postings")])

    assert release.rows == []
    assert release.dropped == 1


def test_a_counted_observation_becomes_a_finding_that_the_cross_check_verifies() -> None:
    release = research.release_observations([_row()])
    findings = research.analyse(release.rows)
    checked = research.cross_check(findings, release.rows)

    assert [row["status"] for row in checked] == ["verified"]
    assert research.verified_only(checked) == checked


def test_a_finding_whose_figure_no_longer_matches_is_disputed_and_not_released() -> None:
    release = research.release_observations([_row()])
    findings = research.analyse(release.rows)
    findings[0]["figure"] = 99
    checked = research.cross_check(findings, release.rows)

    assert checked[0]["status"] == "disputed"
    assert research.verified_only(checked) == []


def _verified(count: int) -> list[dict[str, object]]:
    rows = [_row(raw_value=10 + index, n=10 + index) for index in range(count)]
    release = research.release_observations(rows)
    return research.verified_only(
        research.cross_check(research.analyse(release.rows), release.rows)
    )


def test_a_brief_with_five_or_more_citations_is_released_with_its_citation_list() -> None:
    outcome = research.publish_brief(research.release_findings(_verified(6)).rows)

    assert outcome.status == "ok"
    assert len(outcome.rows) == 1
    assert len(outcome.rows[0]["finding_ids"]) == 6


def test_a_brief_whose_citation_list_the_guard_drops_is_refused_and_not_published() -> None:
    outcome = research.publish_brief(research.release_findings(_verified(3)).rows)

    assert outcome.status == "refused"
    assert outcome.code == "citation_withheld"
    assert outcome.rows == []


def test_no_findings_means_no_brief_and_no_refusal() -> None:
    outcome = research.publish_brief([])

    assert (outcome.status, outcome.code, outcome.rows) == ("ok", "", [])
