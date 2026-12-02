"""The `betty.research.publish` node: Completed carries only storable rows; a guard error fails the step.

Needs the app's dependencies (pydantic); CI runs it. Uses the same real guard and the #226-style
synthetic rows as test_research_publish_acceptance.py. Held-file and source-host env are mocked.
"""

import asyncio
import json

import pytest

from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.betty_research_publish._handler import (
    ResearchPublishConfig,
    ResearchPublishInput,
    handle,
)
from tests.betty.test_research_publish_acceptance import OBS_IDS, _finding


@pytest.fixture
def env(tmp_path, monkeypatch):
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": ["Quill Synthetic Group"]}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
                    encoding="utf-8")
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")


def test_completed_output_is_only_the_storable_rows(env) -> None:
    config = ResearchPublishConfig(kind="finding", stamp=True)
    node_input = ResearchPublishInput(rows=[_finding(12), _finding(12, claim="Quill Synthetic Group grew")])
    result = asyncio.run(handle(config, node_input))
    assert isinstance(result, Completed)
    assert len(result.output.rows) == 1
    assert result.output.rows[0]["privacy_status"] == "pass"


def test_guard_error_fails_the_step(env, monkeypatch) -> None:
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "")
    config = ResearchPublishConfig(kind="finding", stamp=True)
    result = asyncio.run(handle(config, ResearchPublishInput(rows=[_finding(12)])))
    assert isinstance(result, Failed)


def test_unconfigured_step_fails(env) -> None:
    result = asyncio.run(handle(None, None))
    assert isinstance(result, Failed)
