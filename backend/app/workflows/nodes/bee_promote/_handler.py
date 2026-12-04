"""`bee.promote`: turn a planned BEE intake into the ordered writes that publish it. It writes nothing.

The order and the refusals are the importer's own (`publish` in `app.services.bee_import`): data
rows first, the run log and the active-revision pointer last, and any refused write keeps the
old pointer. This node runs that publish against a recording writer, so the output is the exact
write plan. The workflow then performs each write through the table nodes, which enforce the
organization's scope. Two gates are checked here before any write is planned: the intake must
have been planned, and the active revision must still be the one the plan was made against.
"""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services import bee_import as core
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes.bee_intake._handler import BeeIntakeOutput


class BeePromoteConfig(BaseModel):
    """No settings: the table spec is the one packaged with the importer."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class BeePromoteInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    intake: BeeIntakeOutput
    planned_against: str = Field(
        description="The active revision read before intake; empty when there is none yet"
    )
    active_revision: str = Field(
        description="The active revision read just before promotion; must equal planned_against"
    )
    run_id: str = Field(min_length=1, max_length=64)
    now: str = Field(min_length=1, description="ISO time with a timezone, for the run log")


class BeeWrite(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: str
    rows: list[dict[str, Any]]


class BeePromoteOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ready", "refused"]
    code: str = ""
    revision: str = ""
    writes: list[BeeWrite] = Field(default_factory=list)


class _Recorder:
    """Records each upsert in publish's order and reports every one as written."""

    def __init__(self) -> None:
        self.writes: list[BeeWrite] = []

    def ensure_tables(self, cfg: core.Config) -> None:
        return None

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> core.UpsertResult:
        self.writes.append(BeeWrite(table=table, rows=rows))
        return core.UpsertResult(created=len(rows))


def _refused(code: str) -> Completed[BeePromoteOutput]:
    return Completed[BeePromoteOutput](output=BeePromoteOutput(status="refused", code=code))


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Plan the writes for a planned intake, or say which gate refused it."""
    if not isinstance(node_input, BeePromoteInput):
        return Failed(
            error=WorkflowError(
                code="BEE_PROMOTE_NOT_CONFIGURED", message="This step needs a BEE intake"
            )
        )
    intake = node_input.intake
    if intake.status != "planned":
        return _refused(intake.code or "intake_discarded")
    if intake.export is None or not intake.revision:
        return _refused("intake_incomplete")
    if node_input.planned_against != node_input.active_revision:
        return _refused("active_revision_changed")
    try:
        now = datetime.fromisoformat(node_input.now)
    except ValueError:
        now = None
    if now is None or now.tzinfo is None:
        return Failed(
            error=WorkflowError(code="BEE_PROMOTE_BAD_CLOCK", message="now needs a timezone")
        )
    try:
        cfg = core.load_config(core.DEFAULT_SPEC)
    except OSError, ValueError:
        return Failed(
            error=WorkflowError(
                code="BEE_SPEC_UNAVAILABLE", message="The packaged table spec did not load"
            )
        )
    cand = core.Candidate(
        revision=intake.revision,
        export=core.Export(
            export_id=intake.export.export_id,
            exported_at=intake.export.exported_at,
            permission_revision=intake.export.permission_revision,
            policy_version=intake.export.policy_version,
        ),
        tables={name: core.TableRows(rows=rows) for name, rows in intake.rows.items()},
    )
    recorder = _Recorder()
    outcome = core.publish(cand, cfg, recorder, now, node_input.run_id)
    if outcome.status != "promoted" or not outcome.log_written:
        return _refused(outcome.code or "write_plan_failed")
    return Completed[BeePromoteOutput](
        output=BeePromoteOutput(status="ready", revision=intake.revision, writes=recorder.writes)
    )
