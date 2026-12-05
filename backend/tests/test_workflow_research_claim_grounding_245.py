"""A matching number cannot release an unsupported written research claim (#245)."""

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.services import betty_research as research
from app.services import betty_research_guard as guard
from app.workflows.contracts.results import Completed
from app.workflows.nodes.research_cross_check import _handler as checker


@pytest.fixture(autouse=True)
def _synthetic_hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.SOURCE_HOSTS_ENV, "example.test")


def _observations() -> list[dict[str, object]]:
    return research.release_observations(
        [
            {
                "row_id": "a" * 32,
                "source_url": "https://example.test/synthetic-source",
                "retrieved_at": "2026-11-29T05:30:00Z",
                "content_sha256": "b" * 64,
                "country": "SG",
                "metric": "synthetic postings",
                "raw_value": 12,
                "n": 12,
                "unit": "count",
            }
        ]
    ).rows


def _findings(observations: list[dict[str, object]]) -> list[dict[str, object]]:
    return research.analyst_findings(
        [
            {
                "observation_id": observations[0]["row_id"],
                "claim": "A count was observed in the sample",
                "figure": 12,
                "n": 12,
                "unit": "count",
            }
        ],
        observations,
    )


def _verdict(finding: dict[str, object]) -> dict[str, object]:
    return {
        "row_id": finding["row_id"],
        "observation_id": "a" * 32,
        "claim_supported": True,
        "recomputed_figure": 12,
        "recomputed_n": 12,
    }


def test_correct_numbers_do_not_release_an_unsupported_written_claim() -> None:
    observations = _observations()
    findings = _findings(observations)
    findings[0]["claim"] = "The sample proves a nationwide hiring recovery"
    verdict = {**_verdict(findings[0]), "claim_supported": False}

    checked = research.cross_check_verdicts([verdict], findings, observations)

    assert checked[0]["status"] == "disputed"
    assert research.release_findings(checked).rows == []


@pytest.mark.parametrize("missing", ["claim_supported", "observation_id", "row_id", "recomputed_n"])
def test_an_incomplete_support_verdict_is_disputed(missing: str) -> None:
    observations = _observations()
    findings = _findings(observations)
    verdict = _verdict(findings[0])
    del verdict[missing]

    checked = research.cross_check_verdicts([verdict], findings, observations)

    assert checked[0]["status"] == "disputed"
    assert research.release_findings(checked).rows == []


@pytest.mark.parametrize("malformed", [None, {}, "yes", [None], ["verified"]])
def test_missing_or_malformed_verdicts_never_verify(malformed: object) -> None:
    observations = _observations()
    checked = research.cross_check_verdicts(malformed, _findings(observations), observations)
    assert checked[0]["status"] == "disputed"


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("claim_supported", "true"),
        ("claim_supported", 1),
        ("observation_id", "c" * 32),
        ("recomputed_n", 12.0),
        ("recomputed_figure", "12"),
    ],
)
def test_malformed_support_or_wrong_citation_cannot_release(field: str, value: object) -> None:
    observations = _observations()
    findings = _findings(observations)
    verdict = {**_verdict(findings[0]), field: value}
    checked = research.cross_check_verdicts([verdict], findings, observations)
    assert checked[0]["status"] == "disputed"


@pytest.mark.parametrize("claim", [None, "", "  \n ", 12])
def test_a_supported_verdict_cannot_verify_an_invalid_claim(claim: object) -> None:
    observations = _observations()
    findings = _findings(observations)
    findings[0]["claim"] = claim
    checked = research.cross_check_verdicts([_verdict(findings[0])], findings, observations)
    assert checked[0]["status"] == "disputed"
    assert research.cited_observations(findings, observations) == {}


def test_support_requires_the_findings_own_released_citation() -> None:
    observations = _observations()
    findings = _findings(observations)
    verdict = _verdict(findings[0])
    findings[0]["observation_ids"] = []
    checked = research.cross_check_verdicts([verdict], findings, observations)
    assert checked[0]["status"] == "disputed"


def test_duplicate_verdicts_do_not_choose_a_supported_fallback() -> None:
    observations = _observations()
    findings = _findings(observations)
    supported = _verdict(findings[0])
    checked = research.cross_check_verdicts(
        [{**supported, "claim_supported": False}, supported], findings, observations
    )
    assert checked[0]["status"] == "disputed"


def test_supported_claim_with_matching_evidence_and_numbers_can_release() -> None:
    observations = _observations()
    findings = _findings(observations)
    checked = research.cross_check_verdicts([_verdict(findings[0])], findings, observations)
    assert checked[0]["status"] == "verified"
    assert len(research.release_findings(checked).rows) == 1


@pytest.mark.anyio
async def test_checker_request_contains_the_claim_and_only_its_released_facts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observations = _observations()
    findings = _findings(observations)

    @asynccontextmanager
    async def worker_db() -> AsyncIterator[None]:
        yield None

    monkeypatch.setattr(checker, "get_worker_db_context", worker_db)
    monkeypatch.setattr(
        checker.context,
        "current",
        lambda: SimpleNamespace(auth=SimpleNamespace(organization_id=uuid4())),
    )
    monkeypatch.setattr(checker.stage, "read_rows", AsyncMock(side_effect=[findings, observations]))
    monkeypatch.setattr(checker.stage, "stage_rows", AsyncMock(return_value="checked-ref"))
    ask = AsyncMock(
        return_value=checker._model_step.Answer(
            text="", structured={"verdicts": [_verdict(findings[0])]}, agent_run_id=uuid4()
        )
    )
    monkeypatch.setattr(checker._model_step, "ask", ask)

    result = await checker.handle(
        checker.ResearchCrossCheckConfig(model_profile_id=uuid4()),
        checker.ResearchCrossCheckInput(
            upstream_status="ok", findings_ref="findings-ref", observations_ref="released-ref"
        ),
    )

    assert isinstance(result, Completed)
    assert result.output.counts == {"verified": 1, "disputed": 0}
    payload = json.loads(ask.call_args.args[2])
    assert payload == {
        "findings": [
            {
                "row_id": findings[0]["row_id"],
                "observation_id": "a" * 32,
                "claim": findings[0]["claim"],
            }
        ],
        "observations": [{"observation_id": "a" * 32, "n": 12, "figure": 12, "unit": "count"}],
    }
    schema = ask.call_args.args[1].output_schema["properties"]["verdicts"]["items"]
    assert {"claim_supported", "observation_id"} <= set(schema["required"])
    assert schema["properties"]["claim_supported"]["type"] == "boolean"
