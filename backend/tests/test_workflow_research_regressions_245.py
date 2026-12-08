"""Regression coverage for research workflow findings and model-step registration."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.services import betty_research as research
from app.services.workflow_execution import context
from app.workflows import _registry
from app.workflows.contracts.results import Completed
from app.workflows.nodes import research_analyse


def _released_observation() -> dict[str, object]:
    return {
        "row_id": "a" * 32,
        "figure_status": "value",
        "raw_value": 12,
        "n": 12,
        "unit": "count",
        "source_url": "https://example.test/synthetic",
    }


def _finding(figure: int, observations: list[dict[str, object]]) -> list[dict[str, object]]:
    return research.analyst_findings(
        [
            {
                "observation_id": observations[0]["row_id"],
                "claim": "A synthetic count was recorded",
                "figure": figure,
                "n": observations[0]["n"],
                "unit": observations[0]["unit"],
            }
        ],
        observations,
    )


def test_wrong_analyst_figure_stays_disputed_even_when_checker_recomputes_source() -> None:
    observations = [_released_observation()]
    findings = _finding(99, observations)
    verdicts = [
        {
            "row_id": findings[0]["row_id"],
            "claim_supported": True,
            "observation_id": observations[0]["row_id"],
            "recomputed_figure": observations[0]["raw_value"],
            "recomputed_n": observations[0]["n"],
        }
    ]

    checked = research.cross_check_verdicts(verdicts, findings, observations)

    assert checked[0]["status"] == "disputed"
    assert research.verified_only(checked) == []


def test_matching_analyst_and_checker_figures_verify_as_positive_control() -> None:
    observations = [_released_observation()]
    findings = _finding(12, observations)
    verdicts = [
        {
            "row_id": findings[0]["row_id"],
            "claim_supported": True,
            "observation_id": observations[0]["row_id"],
            "recomputed_figure": observations[0]["raw_value"],
            "recomputed_n": observations[0]["n"],
        }
    ]

    checked = research.cross_check_verdicts(verdicts, findings, observations)

    assert [row["status"] for row in checked] == ["verified"]


def test_checker_count_mismatch_cannot_verify_a_finding() -> None:
    observations = [_released_observation()]
    findings = _finding(12, observations)
    verdicts = [
        {
            "row_id": findings[0]["row_id"],
            "claim_supported": True,
            "observation_id": observations[0]["row_id"],
            "recomputed_figure": observations[0]["raw_value"],
            "recomputed_n": 13,
        }
    ]

    checked = research.cross_check_verdicts(verdicts, findings, observations)

    assert checked[0]["status"] == "disputed"


@pytest.mark.security
def test_research_model_nodes_spend_budget_and_check_resources() -> None:
    for node_id in ("research.analyse", "research.cross_check"):
        definition = _registry.get(node_id, 1)

        assert definition.spends_budget is True
        assert definition.resource_check is not None


@pytest.mark.anyio
@pytest.mark.security
async def test_analyst_refuses_when_no_observations_were_released(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    @asynccontextmanager
    async def worker_db() -> AsyncIterator[None]:
        yield None

    monkeypatch.setattr(
        context,
        "current",
        lambda: SimpleNamespace(auth=SimpleNamespace(organization_id=uuid4())),
    )
    monkeypatch.setattr(
        "app.workflows.nodes.research_analyse._handler.get_worker_db_context", worker_db
    )
    monkeypatch.setattr(
        "app.workflows.nodes.research_analyse._handler.stage.read_rows", _empty_rows
    )

    result = await research_analyse.handle(
        research_analyse.ResearchAnalyseConfig(model_profile_id=uuid4()),
        research_analyse.ResearchAnalyseInput(upstream_status="ok", stage_ref="synthetic-ref"),
    )

    assert isinstance(result, Completed)
    assert result.output.status == "refused"
    assert result.output.code == "NO_RELEASED_OBSERVATIONS"


async def _empty_rows(*args: object, **kwargs: object) -> list[dict[str, object]]:
    return []


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    monkeypatch.setenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", "1")
