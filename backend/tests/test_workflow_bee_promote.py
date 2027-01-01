"""`bee.promote`: the gates that refuse a plan before any staged batch is read.

Each gate here returns before the database is touched. The staged path, the refs, and the engine
run are covered by tests/integration/test_workflow_bee_pipeline.py.
"""

import pytest

from app.workflows.contracts.results import Completed
from app.workflows.nodes.bee_intake._handler import BeeExport, BeeIntakeOutput
from app.workflows.nodes.bee_promote._handler import BeePromoteInput, handle

pytestmark = pytest.mark.anyio

EXPORT = BeeExport(
    export_id="export-1",
    exported_at="2026-11-30T00:00:00+00:00",
    permission_revision="perm-1",
    policy_version="1",
)


def _planned() -> BeeIntakeOutput:
    return BeeIntakeOutput(
        status="planned",
        revision="content-1",
        export=EXPORT,
        stage_refs={"bee_sources": "00000000-0000-0000-0000-000000000001"},
    )


async def test_a_discarded_intake_is_refused_with_its_code() -> None:
    discarded = BeeIntakeOutput(status="discarded", code="inventory_stale")
    result = await handle(
        None,
        BeePromoteInput(
            intake=discarded,
            planned_against="",
            active_revision="",
            run_id="r",
            now="2026-12-01T00:00:00+00:00",
        ),
    )
    assert isinstance(result, Completed)
    assert result.output.status == "refused"
    assert result.output.code == "inventory_stale"
    assert result.output.writes == []


async def test_a_moved_active_revision_is_refused_before_any_read() -> None:
    result = await handle(
        None,
        BeePromoteInput(
            intake=_planned(),
            planned_against="content-0",
            active_revision="content-1",
            run_id="r",
            now="2026-12-01T00:00:00+00:00",
        ),
    )
    assert isinstance(result, Completed)
    assert result.output.status == "refused"
    assert result.output.code == "active_revision_changed"
    assert result.output.writes == []


async def test_the_active_revision_collected_again_is_unchanged_and_writes_nothing() -> None:
    result = await handle(
        None,
        BeePromoteInput(
            intake=_planned(),
            planned_against="content-1",
            active_revision="content-1",
            run_id="r",
            now="2026-12-01T00:00:00+00:00",
        ),
    )
    assert isinstance(result, Completed)
    assert result.output.status == "unchanged"
    assert result.output.revision == "content-1"
    assert result.output.writes == []


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
