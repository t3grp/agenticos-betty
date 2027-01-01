"""The BEE intake graph is scheduled twice daily SGT and fails closed on stale source.

Pure graph and handler tests: no database, no worker, no network. Synthetic ids only.
"""

import uuid
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import pytest

from app.core.cron import schedule_next
from app.workflows import bee_pipeline
from app.workflows.nodes.bee_intake._handler import BeeExport, BeeIntakeOutput
from app.workflows.nodes.bee_promote._handler import BeePromoteInput
from app.workflows.nodes.bee_promote._handler import handle as promote_handle

pytestmark = pytest.mark.anyio

TABLES = {
    name: (uuid.UUID(int=index + 1), 1)
    for index, name in enumerate((*bee_pipeline.DATA_TABLES, bee_pipeline.SYNC_TABLE))
}


def test_graph_starts_from_twice_daily_schedule() -> None:
    graph = bee_pipeline.build_graph(TABLES)
    entry = graph.node_by_id[graph.entry_node_id]
    assert entry.definition_id == "trigger.schedule"
    assert entry.config["schedule_kind"] == "cron"
    assert entry.config["cron_expression"] == "30 6,18 * * *"
    assert bee_pipeline.TIMEZONE == "Asia/Singapore"


def test_cron_fires_0630_and_1830_singapore_time() -> None:
    sgt = ZoneInfo("Asia/Singapore")
    before_morning = datetime(2026, 12, 14, 22, 0, tzinfo=UTC)  # 06:00 SGT on 15 Dec
    morning = schedule_next(
        schedule_kind="cron",
        interval_seconds=None,
        cron_expression=bee_pipeline.SCHEDULE_CRON,
        now=before_morning,
        time_zone=bee_pipeline.TIMEZONE,
    )
    assert morning.astimezone(sgt).strftime("%H:%M") == "06:30"
    evening = schedule_next(
        schedule_kind="cron",
        interval_seconds=None,
        cron_expression=bee_pipeline.SCHEDULE_CRON,
        now=morning,
        time_zone=bee_pipeline.TIMEZONE,
    )
    assert evening.astimezone(sgt).strftime("%H:%M") == "18:30"
    assert evening.astimezone(sgt).date() == morning.astimezone(sgt).date()


def test_graph_ids_are_deterministic_so_reinstall_is_a_noop() -> None:
    first = bee_pipeline.build_graph(TABLES)
    second = bee_pipeline.build_graph(TABLES)
    assert first.model_dump(mode="json") == second.model_dump(mode="json")


@pytest.mark.parametrize("collect", [True, False])
def test_intake_reads_this_ticks_collection_or_the_latest_payload(collect: bool) -> None:
    graph = bee_pipeline.build_graph(TABLES, collect=collect)
    intake = next(n for n in graph.nodes if n.definition_id == "bee.intake")
    bound = {b.target_field: b.source for b in graph.bindings if b.target_node_id == intake.id}
    if collect:
        collector = next(n for n in graph.nodes if n.definition_id == "bee.collect")
        assert bound["payload_ref"].node_id == collector.id
        assert bound["payload_ref"].field_path == ("payload_ref",)
    else:
        assert bound["payload_ref"].value == bee_pipeline.LATEST_PAYLOAD_REF
    assert bound["checked_at"].field_path == ("fired_at",)


def _promote_input(*, planned_against: str, active_revision: str) -> BeePromoteInput:
    return BeePromoteInput(
        intake=BeeIntakeOutput(
            status="planned",
            revision="content-1",
            export=BeeExport(
                export_id="synthetic",
                exported_at="2026-12-15T00:00:00+00:00",
                permission_revision="synthetic",
                policy_version="1",
            ),
            stage_refs={"bee_sources": str(uuid.UUID(int=9))},
        ),
        planned_against=planned_against,
        active_revision=active_revision,
        now="2026-12-15T06:30:00+08:00",
    )


async def test_already_active_revision_is_unchanged_not_reingested() -> None:
    result = await promote_handle(
        None, _promote_input(planned_against="content-1", active_revision="content-1")
    )
    assert result.output.status == "unchanged"


async def test_pointer_moved_during_run_is_refused() -> None:
    result = await promote_handle(
        None, _promote_input(planned_against="content-0", active_revision="content-2")
    )
    assert result.output.status == "refused"
    assert result.output.code == "active_revision_changed"


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
