"""The `betty.research.publish` node: config, empty graph input, schema refusal, batch limit, guard errors.

Needs the app's dependencies (pydantic); CI runs it, not a laptop. The service is faked; the verdicts come
from the real guard, using the synthetic fixtures of the acceptance file.
"""

import asyncio
import importlib.util
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.services import betty_research_publish as publication
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.betty_research_publish import _handler
from app.workflows.nodes.betty_research_publish._handler import (
    ResearchPublishConfig,
    ResearchPublishInput,
    handle,
)

HERE = Path(__file__).resolve().parent
ORG = "00000000-0000-4000-8000-00000000000e"
COLLECTOR = "11111111-1111-4111-8111-111111111111"
OUTSIDER = "22222222-2222-4222-8222-222222222222"
OBS_ID = uuid.UUID("00000000-0000-4000-8000-0000000000a1")
FIND_ID = uuid.UUID("00000000-0000-4000-8000-0000000000a2")


def _contract():
    spec = importlib.util.spec_from_file_location(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _obs(i: int, metric: str = "alpha metric a", **overrides) -> dict:
    acc = importlib.util.spec_from_file_location(
        "acc", HERE / "test_research_publish_acceptance.py"
    )
    module = importlib.util.module_from_spec(acc)
    acc.loader.exec_module(module)
    return module._obs(i, metric=metric, **overrides)


def _obs_batch(count: int) -> list[dict]:
    acc = importlib.util.spec_from_file_location(
        "acc", HERE / "test_research_publish_acceptance.py"
    )
    module = importlib.util.module_from_spec(acc)
    acc.loader.exec_module(module)
    return [module._obs(i) for i in range(count)]


def _table(slot: str, table_id: uuid.UUID, *, columns=None, name=None, visibility="team"):
    contract = _contract()
    cols = columns or [
        SimpleNamespace(
            label=label, type=kind, archived=False, options=[SimpleNamespace(label=o) for o in opts]
        )
        for label, (kind, opts) in contract.EXPECTED[slot].items()
    ]
    return SimpleNamespace(
        id=table_id, name=name or f"Betty · research_{slot}", visibility=visibility, columns=cols
    )


@pytest.fixture
def env(tmp_path, monkeypatch):
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": ["Quill Synthetic Group"]}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(
        json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
        encoding="utf-8",
    )
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")
    monkeypatch.setenv("BETTY_RESEARCH_COLLECTOR_USER_IDS", COLLECTOR)


def _fake(
    monkeypatch,
    *,
    observations,
    findings=(),
    obs_table=None,
    find_table=None,
    has_more=False,
    writer=None,
    delete_between_pages=False,
) -> None:
    writer = {
        "created_by": uuid.UUID(COLLECTOR),
        "updated_by": uuid.UUID(COLLECTOR),
        "created_source": None,
        "updated_source": None,
    } | (writer or {})
    tables = {
        OBS_ID: obs_table or _table("observations", OBS_ID),
        FIND_ID: find_table or _table("findings", FIND_ID),
    }
    raw_rows = {OBS_ID: list(observations), FIND_ID: list(findings)}
    rows = {
        key: [
            SimpleNamespace(
                fields=row,
                id=uuid.UUID(int=index + 1),
                created_at=datetime(2026, 1, 1, tzinfo=UTC),
                **writer,
            )
            for index, row in enumerate(values)
        ]
        for key, values in raw_rows.items()
    }
    deleted = False

    class FakeService:
        def __init__(self, _db) -> None: ...

        async def describe_table(self, _auth, table_id):
            return tables[uuid.UUID(str(table_id))]

        async def list_records(self, _auth, table_id, query, *, after_cursor=None):
            nonlocal deleted
            key = table_id if isinstance(table_id, uuid.UUID) else uuid.UUID(str(table_id))
            candidates = rows[key]
            if after_cursor is None:
                candidates = candidates[query.skip :]
            else:
                candidates = [
                    record for record in candidates if (record.created_at, record.id) > after_cursor
                ]
            items = candidates[: query.limit]
            more = has_more or len(candidates) > query.limit
            if delete_between_pages and key == FIND_ID and more and not deleted:
                rows[key].pop(0)
                deleted = True
            return SimpleNamespace(items=items, has_more=more)

    async def fake_with_service(work):
        return await work(FakeService(None), SimpleNamespace(organization_id=uuid.UUID(ORG)))

    monkeypatch.setattr(_handler, "with_service", fake_with_service)
    monkeypatch.setattr(_handler, "record_output", lambda _table, record: record)


def _config(mode: str) -> ResearchPublishConfig:
    return ResearchPublishConfig(
        mode=mode,
        table=TableIORef(table_id=OBS_ID, schema_version=1),
        findings_table=TableIORef(table_id=FIND_ID, schema_version=1),
    )


def _run(config, node_input=None):
    return asyncio.run(handle(config, node_input or ResearchPublishInput()))


def test_config_accepts_only_the_two_modes_and_needs_both_tables() -> None:
    _config("findings")
    _config("briefs")
    with pytest.raises(ValidationError):
        ResearchPublishConfig(
            mode="cross-check",
            table=TableIORef(table_id=OBS_ID, schema_version=1),
            findings_table=TableIORef(table_id=FIND_ID, schema_version=1),
        )
    with pytest.raises(ValidationError):
        ResearchPublishConfig(mode="findings", table=TableIORef(table_id=OBS_ID, schema_version=1))


def test_graph_input_rejects_any_rows() -> None:
    assert ResearchPublishInput(review_fingerprint="a" * 64).review_fingerprint == "a" * 64
    with pytest.raises(ValidationError):
        ResearchPublishInput(rows=[_obs(0)])
    with pytest.raises(ValidationError):
        ResearchPublishInput(review_fingerprint="not-a-fingerprint")


def test_brief_mode_requires_a_server_review_snapshot() -> None:
    result = _run(_config("briefs"))
    assert isinstance(result, Failed)
    assert result.error.code == "RESEARCH_REVIEW_SNAPSHOT_REQUIRED"


def test_findings_mode_returns_the_corroborated_rows(env, monkeypatch) -> None:
    _fake(monkeypatch, observations=[_obs(i) for i in range(5)])
    result = _run(_config("findings"))
    assert isinstance(result, Completed)
    assert len(result.output.rows) == 1 and result.output.rows[0]["status"] == "verified"
    assert result.output.review_fingerprint == publication.reviewable_findings_fingerprint(
        result.output.rows
    )


def test_brief_mode_recomputes_only_the_reviewed_finding_snapshot(env, monkeypatch) -> None:
    observations = [
        _obs(topic_index * 5 + i, metric=f"alpha metric {metric}")
        for topic_index, metric in enumerate("abcde")
        for i in range(5)
    ]
    reviewed = publication.publish_findings(observations, [], organization_id=ORG)
    assert all("metric" not in row and "country" not in row for row in reviewed)
    fingerprint = publication.reviewable_findings_fingerprint(reviewed)
    _fake(monkeypatch, observations=observations, findings=reviewed)

    result = _run(
        _config("briefs"),
        ResearchPublishInput(review_fingerprint=fingerprint),
    )

    assert isinstance(result, Completed)
    assert len(result.output.rows) == 1
    assert "alpha metric a (SG)" in result.output.rows[0]["summary"]
    assert "alpha metric e (SG)" in result.output.rows[0]["summary"]


def test_brief_mode_fails_closed_when_observations_change_after_review(env, monkeypatch) -> None:
    reviewed_observations = [
        _obs(topic_index * 5 + i, metric=f"alpha metric {metric}")
        for topic_index, metric in enumerate("abcde")
        for i in range(5)
    ]
    reviewed = publication.publish_findings(reviewed_observations, [], organization_id=ORG)
    fingerprint = publication.reviewable_findings_fingerprint(reviewed)
    changed_observations = [
        _obs(
            topic_index * 5 + i,
            metric=f"alpha metric {metric}",
            n=8,
            figure=8,
            raw_value=8,
            source_url=f"https://example.test/statistics/revised-survey/record-{chr(97 + i)}",
        )
        for topic_index, metric in enumerate("abcde")
        for i in range(5)
    ]
    changed = publication.publish_findings(changed_observations, reviewed, organization_id=ORG)
    assert [row["row_id"] for row in changed] == [row["row_id"] for row in reviewed]
    assert [row["observation_ids"] for row in changed] == [
        row["observation_ids"] for row in reviewed
    ]
    assert [row["figure"] for row in changed] != [row["figure"] for row in reviewed]
    assert [row["source_url"] for row in changed] != [row["source_url"] for row in reviewed]
    assert publication.reviewable_findings_fingerprint(changed) != fingerprint
    _fake(monkeypatch, observations=changed_observations, findings=reviewed)

    result = _run(
        _config("briefs"),
        ResearchPublishInput(review_fingerprint=fingerprint),
    )

    assert isinstance(result, Failed)
    assert result.error.code == "RESEARCH_REVIEW_SNAPSHOT_CHANGED"


def test_a_substituted_table_fails_before_any_row_is_read(env, monkeypatch) -> None:
    scratch = _table("observations", OBS_ID, name="Scratch observations")
    _fake(monkeypatch, observations=[_obs(i) for i in range(5)], obs_table=scratch)
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_TABLE_SCHEMA"


def test_batch_over_one_page_is_loaded_completely(env, monkeypatch) -> None:
    _fake(monkeypatch, observations=_obs_batch(105))
    result = _run(_config("findings"))
    assert isinstance(result, Completed)
    assert len(json.loads(result.output.rows[0]["observation_ids"])) == 105


def test_a_delete_between_pages_does_not_skip_stored_findings(env, monkeypatch) -> None:
    findings = [{"row_id": uuid.UUID(int=i + 1).hex, "status": "verified"} for i in range(105)]
    _fake(monkeypatch, observations=[], findings=findings, delete_between_pages=True)

    result = _run(_config("findings"))

    assert isinstance(result, Completed)
    revoked_ids = {row["row_id"] for row in result.output.rows}
    assert {row["row_id"] for row in findings[1:]} <= revoked_ids


def test_batch_over_hard_row_limit_fails_closed(env, monkeypatch) -> None:
    monkeypatch.setattr(_handler, "MAX_BATCH_ROWS", 100)
    observations = [{"row_id": f"{i:032x}"} for i in range(101)]
    _fake(monkeypatch, observations=observations)
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_BATCH_TOO_LARGE"


def test_pagination_stalled_after_empty_page_fails_closed(env, monkeypatch) -> None:
    _fake(monkeypatch, observations=[_obs(0)], has_more=True)
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_BATCH_TOO_LARGE"


def test_guard_error_fails_the_step(env, monkeypatch) -> None:
    _fake(monkeypatch, observations=[_obs(i) for i in range(5)])
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "")
    result = _run(_config("findings"))
    assert isinstance(result, Failed)


def test_unconfigured_step_fails() -> None:
    assert isinstance(_run(None, None), Failed)


def test_an_observation_written_by_an_unapproved_principal_fails_the_batch(
    env, monkeypatch
) -> None:
    _fake(
        monkeypatch,
        observations=[_obs(i) for i in range(5)],
        writer={"created_by": uuid.UUID(OUTSIDER), "updated_by": uuid.UUID(OUTSIDER)},
    )
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_UNTRUSTED_AUTHOR"
    assert "11111111" not in result.error.message and "2222" not in result.error.message


def test_an_approved_creator_whose_latest_edit_is_untrusted_fails_the_batch(
    env, monkeypatch
) -> None:
    _fake(
        monkeypatch,
        observations=[_obs(i) for i in range(5)],
        writer={"updated_by": uuid.UUID(OUTSIDER)},
    )
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_UNTRUSTED_AUTHOR"


def test_no_configured_collector_fails_before_any_row_is_read(env, monkeypatch) -> None:
    monkeypatch.setenv("BETTY_RESEARCH_COLLECTOR_USER_IDS", "")
    _fake(monkeypatch, observations=[_obs(i) for i in range(5)])
    result = _run(_config("findings"))
    assert isinstance(result, Failed) and result.error.code == "RESEARCH_COLLECTOR_NOT_CONFIGURED"
