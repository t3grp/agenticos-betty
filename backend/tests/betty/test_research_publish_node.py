"""The `betty.research.publish` node: mode/table config, empty graph input, fake-service runs.

Needs the app's dependencies (pydantic); CI runs it. The service and record access are faked here;
the verdicts come from the real guard, using the synthetic fixtures in the acceptance file.
"""

import asyncio
import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.betty_research_publish import _handler
from app.workflows.nodes.betty_research_publish._handler import (
    ResearchPublishConfig,
    ResearchPublishInput,
    handle,
)
from app.workflows.contracts.io import TableIORef
from tests.betty.test_research_publish_acceptance import _obs

TABLE = TableIORef(table_id="00000000-0000-0000-0000-00000000f222")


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


def _fake_service(monkeypatch, records: list[dict], has_more: bool = False) -> None:
    """Replace the DB-bound service with one that serves `records` as the table's current-org rows."""

    class FakeService:
        def __init__(self, _db) -> None: ...

        async def describe_table(self, _auth, table_id):
            return SimpleNamespace(id=table_id)

        async def list_records(self, _auth, _table_id, _query):
            return SimpleNamespace(items=[SimpleNamespace(fields=r) for r in records], has_more=has_more)

    async def fake_with_service(work):
        return await work(FakeService(None), SimpleNamespace())

    monkeypatch.setattr(_handler, "with_service", fake_with_service)
    monkeypatch.setattr(_handler, "record_output", lambda _table, record: record)


def _run(config, node_input=None):
    return asyncio.run(handle(config, node_input or ResearchPublishInput()))


def test_config_accepts_only_the_two_modes() -> None:
    ResearchPublishConfig(mode="findings", table=TABLE)
    ResearchPublishConfig(mode="briefs", table=TABLE)
    with pytest.raises(ValidationError):
        ResearchPublishConfig(mode="cross-check", table=TABLE)


def test_graph_input_rejects_any_rows() -> None:
    """Rows can never come from the graph: the input model takes no fields."""
    with pytest.raises(ValidationError):
        ResearchPublishInput(rows=[_obs(0)])


def test_findings_mode_returns_only_storable_corroborated_rows(env, monkeypatch) -> None:
    _fake_service(monkeypatch, [_obs(i) for i in range(5)])
    result = _run(ResearchPublishConfig(mode="findings", table=TABLE))
    assert isinstance(result, Completed)
    assert len(result.output.rows) == 1
    assert result.output.rows[0]["status"] == "verified"
    assert result.output.rows[0]["n"] == 7


def test_findings_mode_withholds_a_count_of_three(env, monkeypatch) -> None:
    _fake_service(monkeypatch, [_obs(i) for i in range(3)])
    result = _run(ResearchPublishConfig(mode="findings", table=TABLE))
    assert isinstance(result, Completed)
    assert result.output.rows == []


def test_batch_over_one_page_fails_closed(env, monkeypatch) -> None:
    _fake_service(monkeypatch, [_obs(0)], has_more=True)
    result = _run(ResearchPublishConfig(mode="findings", table=TABLE))
    assert isinstance(result, Failed)
    assert result.error.code == "RESEARCH_BATCH_TOO_LARGE"


def test_guard_error_fails_the_step(env, monkeypatch) -> None:
    _fake_service(monkeypatch, [_obs(i) for i in range(5)])
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "")
    result = _run(ResearchPublishConfig(mode="findings", table=TABLE))
    assert isinstance(result, Failed)


def test_unconfigured_step_fails() -> None:
    result = _run(None, None)
    assert isinstance(result, Failed)
