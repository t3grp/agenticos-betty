"""The BEE research chain's pure steps, on synthetic count-bearing fixtures.

The analyst and cross-checker are models; here their answers are plain synthetic data. What is
pinned is what the code does with an answer: only a cited, released observation with its own count
becomes a finding; the cross-checker sees no claim; a finding is verified only when the checker
recomputed it from its observation; a brief keeps its full citation list or is refused. Nothing
here calls a model.
"""

import uuid
from typing import Any

import pytest

from app.services import betty_research as research
from app.services import betty_research_guard as guard
from app.workflows.research_pipeline import SameModelProfileError, build_graph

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


def _released(*rows: dict[str, object]) -> list[dict[str, object]]:
    return research.release_observations(list(rows)).rows


def _answer_for(released: list[dict[str, object]]) -> list[dict[str, object]]:
    """A synthetic analyst answer: one finding per released figure, citing its own observation."""
    return [
        {
            "observation_id": row["row_id"],
            "claim": "A count was observed in the sample",
            "figure": row["raw_value"],
            "n": row["n"],
            "unit": row["unit"],
        }
        for row in released
        if row.get("figure_status") == "value"
    ]


def _verdicts_from_observations(
    released: list[dict[str, object]], findings: list[dict[str, object]]
) -> list[dict[str, object]]:
    """A synthetic cross-checker that recomputes each finding from its observation alone."""
    by_id = {str(row["row_id"]): row for row in released}
    out: list[dict[str, object]] = []
    for finding in findings:
        observation = by_id[str(finding["observation_ids"][0])]
        out.append(
            {
                "row_id": finding["row_id"],
                "claim_supported": True,
                "observation_id": finding["observation_ids"][0],
                "recomputed_figure": observation["raw_value"],
                "recomputed_n": observation["n"],
            }
        )
    return out


def test_a_macro_row_is_withheld_as_missing_count_and_cannot_be_cited() -> None:
    macro = _row(raw_value=12.5, unit="percent")
    del macro["n"]
    released = _released(macro)

    assert research.release_observations([macro]).withheld == {"missing_count": 1}
    assert research.analyst_findings(_answer_for(released), released) == []


def test_a_count_of_three_never_reaches_a_finding() -> None:
    released = _released(_row(raw_value=3, n=3))

    assert research.release_observations([_row(raw_value=3, n=3)]).withheld == {"small_count": 1}
    assert research.analyst_findings(_answer_for(released), released) == []


def test_an_analyst_citation_to_an_unreleased_observation_is_dropped() -> None:
    released = _released(_row())
    answer = [
        *_answer_for(released),
        {"observation_id": "f" * 32, "claim": "x", "figure": 1, "n": 9, "unit": "count"},
    ]

    findings = research.analyst_findings(answer, released)

    assert [f["observation_ids"] for f in findings] == [[released[0]["row_id"]]]


def test_an_analyst_count_that_differs_from_the_observation_is_dropped() -> None:
    released = _released(_row(n=12))
    answer = [
        {
            "observation_id": released[0]["row_id"],
            "claim": "x",
            "figure": 12,
            "n": 99,
            "unit": "count",
        }
    ]

    assert research.analyst_findings(answer, released) == []


def test_a_checker_that_recomputes_the_same_figure_verifies_the_finding() -> None:
    released = _released(_row())
    findings = research.analyst_findings(_answer_for(released), released)
    checked = research.cross_check_verdicts(
        _verdicts_from_observations(released, findings), findings, released
    )

    assert [row["status"] for row in checked] == ["verified"]


def test_a_checker_that_disagrees_disputes_the_finding_and_it_is_not_released() -> None:
    released = _released(_row())
    findings = research.analyst_findings(_answer_for(released), released)
    wrong = [{"row_id": findings[0]["row_id"], "recomputed_figure": 99, "recomputed_n": 12}]
    checked = research.cross_check_verdicts(wrong, findings, released)

    assert checked[0]["status"] == "disputed"
    assert research.verified_only(checked) == []


def test_a_finding_with_no_checker_verdict_is_disputed_fail_closed() -> None:
    released = _released(_row())
    findings = research.analyst_findings(_answer_for(released), released)
    checked = research.cross_check_verdicts([], findings, released)

    assert [row["status"] for row in checked] == ["disputed"]


def test_the_checker_is_shown_the_claim_and_its_cited_facts_but_not_the_analyst_figure() -> None:
    released = _released(_row())
    findings = research.analyst_findings(_answer_for(released), released)
    view = research.cited_observations(findings, released)

    assert view["findings"][0]["claim"] == "A count was observed in the sample"
    assert set(view["findings"][0]) == {"row_id", "observation_id", "claim"}
    assert "figure" not in view["findings"][0]
    assert view["observations"][0]["figure"] == _row()["raw_value"]


def _verified(count: int) -> list[dict[str, object]]:
    released = _released(*[_row(raw_value=10 + i, n=10 + i) for i in range(count)])
    findings = research.analyst_findings(_answer_for(released), released)
    return research.verified_only(
        research.cross_check_verdicts(
            _verdicts_from_observations(released, findings), findings, released
        )
    )


def test_a_brief_with_five_or_more_citations_is_released_with_its_citation_list() -> None:
    outcome = research.publish_brief(research.release_findings(_verified(6)).rows)

    assert outcome.status == "ok"
    assert len(outcome.rows[0]["finding_ids"]) == 6


def test_a_brief_whose_citation_list_the_guard_drops_is_refused_and_not_published() -> None:
    outcome = research.publish_brief(research.release_findings(_verified(3)).rows)

    assert (outcome.status, outcome.code, outcome.rows) == ("refused", "citation_withheld", [])


def test_the_same_model_for_analyst_and_checker_refuses_the_graph() -> None:
    profile = uuid.uuid4()
    with pytest.raises(SameModelProfileError):
        build_graph(analyst_profile_id=profile, checker_profile_id=profile)
