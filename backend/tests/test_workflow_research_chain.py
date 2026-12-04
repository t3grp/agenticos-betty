"""The BEE research chain on synthetic, count-bearing fixtures.

A macro observation with no integer `n` is withheld by the guard and yields no finding, so it can
never be cited. Fixtures are synthetic: the held names are invented and the source is example.test.
"""

from typing import Any

import pytest

from app.services import betty_research
from app.services import betty_research_guard as guard
from app.workflows.contracts.results import Completed
from app.workflows.nodes.research_analyse._handler import (
    ResearchAnalyseInput,
)
from app.workflows.nodes.research_analyse._handler import (
    handle as analyse_handle,
)
from app.workflows.nodes.research_brief._handler import ResearchBriefInput
from app.workflows.nodes.research_brief._handler import handle as brief_handle
from app.workflows.nodes.research_cross_check._handler import (
    ResearchCrossCheckInput,
)
from app.workflows.nodes.research_cross_check._handler import (
    handle as cross_handle,
)
from app.workflows.nodes.research_guard._handler import ResearchGuardInput
from app.workflows.nodes.research_guard._handler import handle as guard_handle
from app.workflows.nodes.research_privacy_review._handler import (
    ResearchPrivacyReviewInput,
)
from app.workflows.nodes.research_privacy_review._handler import (
    handle as privacy_handle,
)

pytestmark = pytest.mark.anyio

SHA = "a" * 64
COUNTED = "0123456789abcdef0123456789abcdef"
COUNTED_2 = "fedcba9876543210fedcba9876543210"
MACRO = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
SMALL = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"


@pytest.fixture(autouse=True)
def _hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.SOURCE_HOSTS_ENV, "example.test")


def _observation(**overrides: Any) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": COUNTED,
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
    """A BEE macro row: a percentage with no integer count."""
    row = _observation(row_id=MACRO, raw_value=12.5, unit="percent")
    del row["n"]
    return row


def _output(result: object) -> Any:
    assert isinstance(result, Completed)
    return result.output


async def _guarded(rows: list[dict[str, object]]) -> list[dict[str, object]]:
    return _output(await guard_handle(None, ResearchGuardInput(rows=rows))).rows


async def test_macro_row_is_withheld_and_yields_no_finding() -> None:
    released = await _guarded([_macro()])

    assert released[0]["figure_status"] == "withheld"
    assert "raw_value" not in released[0]
    assert betty_research.analyse(released) == []


async def test_counted_row_passes_the_chain_to_a_brief() -> None:
    released = await _guarded([_observation()])
    findings = _output(await analyse_handle(None, ResearchAnalyseInput(observations=released)))
    checked = _output(
        await cross_handle(
            None,
            ResearchCrossCheckInput(findings=findings.findings, observations=released),
        )
    )
    reviewed = _output(
        await privacy_handle(None, ResearchPrivacyReviewInput(findings=checked.findings))
    )
    briefs = _output(await brief_handle(None, ResearchBriefInput(findings=reviewed.findings)))

    assert [row["status"] for row in checked.findings] == ["verified"]
    assert len(reviewed.findings) == 1
    # The guard drops an id list shorter than its publish minimum, so a one-finding brief goes out
    # without its citation list. That is the guard's rule, kept exact here, and it is reported.
    assert len(briefs.briefs) == 1
    assert "finding_ids" not in briefs.briefs[0]


async def test_small_count_is_withheld_and_yields_no_finding() -> None:
    released = await _guarded([_observation(row_id=SMALL, raw_value=3, n=3)])

    assert released[0]["figure_status"] == "withheld"
    assert betty_research.analyse(released) == []


async def test_disputed_finding_is_not_released_or_cited() -> None:
    released = await _guarded([_observation()])
    findings = betty_research.analyse(released)
    findings[0]["figure"] = 99
    checked = betty_research.cross_check(findings, released)
    reviewed = _output(await privacy_handle(None, ResearchPrivacyReviewInput(findings=checked)))
    briefs = _output(await brief_handle(None, ResearchBriefInput(findings=reviewed.findings)))

    assert checked[0]["status"] == "disputed"
    assert reviewed.findings == []
    assert briefs.briefs == []


async def test_guard_error_refuses_the_batch(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*args: object, **kwargs: object) -> list[dict[str, object]]:
        raise guard.ResearchGuardError("held names unreadable")

    monkeypatch.setattr(guard, "publish_research_rows", broken)
    output = _output(await guard_handle(None, ResearchGuardInput(rows=[_observation()])))

    assert output.status == "refused"
    assert output.code == "guard_error"
    assert output.rows == []


async def test_analyse_is_deterministic_for_the_same_batch() -> None:
    released = await _guarded([_observation(), _observation(row_id=COUNTED_2, raw_value=20, n=20)])

    assert betty_research.analyse(released) == betty_research.analyse(released)
