"""`bee.promote`: the write plan for a planned intake, and the gates before it.

Runs the intake node first on the synthetic fixture, then promotes its output. Each test changes
one gate's input. Writes are planned, never performed here.
"""

import copy
import json
from pathlib import Path

import pytest

from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.bee_intake._handler import BeeIntakeConfig, BeeIntakeInput
from app.workflows.nodes.bee_intake._handler import handle as intake
from app.workflows.nodes.bee_promote._handler import BeePromoteConfig, BeePromoteInput
from app.workflows.nodes.bee_promote._handler import handle as promote

FIXTURE = Path(__file__).parent / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"

pytestmark = pytest.mark.anyio


async def _intake_output(checked_at: str = CHECKED_AT, payload: dict | None = None):
    data = copy.deepcopy(payload or json.loads(FIXTURE.read_text(encoding="utf-8")))
    result = await intake(
        BeeIntakeConfig(),
        BeeIntakeInput(checked_at=checked_at, catalog=data["catalog"], pages=data["pages"]),
    )
    assert isinstance(result, Completed)
    return result.output


def _input(intake_out, *, planned_against="", active="", run_id="run-1", now=CHECKED_AT):
    return BeePromoteInput(
        intake=intake_out,
        planned_against=planned_against,
        active_revision=active,
        run_id=run_id,
        now=now,
    )


async def test_a_planned_intake_yields_data_rows_then_pointer_then_run_log() -> None:
    out = await _intake_output()
    result = await promote(BeePromoteConfig(), _input(out))
    assert isinstance(result, Completed)
    plan = result.output
    assert plan.status == "ready"
    assert plan.revision == out.revision == "content-1"
    tables = [w.table for w in plan.writes]
    data_tables = list(out.rows)
    assert tables[: len(data_tables)] == data_tables
    pointer, run_log = plan.writes[-2], plan.writes[-1]
    assert pointer.table == run_log.table == "bee_sync_runs"
    assert pointer.rows[0]["external_id"] == "pointer"
    assert pointer.rows[0]["values"]["status"] == "active"
    assert run_log.rows[0]["external_id"] == "run-run-1"


async def test_a_rerun_writes_the_same_external_ids_so_it_updates_in_place() -> None:
    out = await _intake_output()
    first = await promote(BeePromoteConfig(), _input(out))
    second = await promote(BeePromoteConfig(), _input(out, run_id="run-2"))
    assert isinstance(first, Completed) and isinstance(second, Completed)
    data_names = list(out.rows)
    for name in data_names:
        ids_a = [r["external_id"] for w in first.output.writes if w.table == name for r in w.rows]
        ids_b = [r["external_id"] for w in second.output.writes if w.table == name for r in w.rows]
        assert ids_a and ids_a == ids_b


async def test_a_moved_active_revision_refuses_and_plans_no_writes() -> None:
    out = await _intake_output()
    result = await promote(
        BeePromoteConfig(), _input(out, planned_against="content-0", active="content-1")
    )
    assert isinstance(result, Completed)
    assert result.output.status == "refused"
    assert result.output.code == "active_revision_changed"
    assert result.output.writes == []


async def test_a_discarded_intake_is_refused_with_its_code() -> None:
    out = await _intake_output(checked_at="2027-01-01T00:00:00+00:00")
    assert out.status == "discarded"
    result = await promote(BeePromoteConfig(), _input(out))
    assert isinstance(result, Completed)
    assert result.output.status == "refused"
    assert result.output.code == "inventory_stale"
    assert result.output.writes == []


async def test_a_promotion_clock_without_a_timezone_is_a_node_failure() -> None:
    out = await _intake_output()
    result = await promote(BeePromoteConfig(), _input(out, now="2026-12-01T00:00:00"))
    assert isinstance(result, Failed)
    assert result.error.code == "BEE_PROMOTE_BAD_CLOCK"
