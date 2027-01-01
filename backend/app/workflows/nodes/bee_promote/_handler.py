"""`bee.promote`: check a planned BEE intake against the importer's publish gates. It writes nothing.

The order and the refusals are the importer's own (`publish` in `app.services.bee_import`): data
tables first, then the run log and the active-revision pointer, and any refused write keeps the old
pointer. This node reads each staged batch through its ref, runs that publish against a recording
writer, and returns only refs and counts. The write steps perform the writes later, each reading its
own batch. Gates here, before any plan: the intake was planned, and the active revision is still the
one the plan was made against.
"""

from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.db.session import get_worker_db_context
from app.services import bee_import as core
from app.services import bee_stage
from app.services.workflow_execution import context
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
    run_id: str = Field(
        default="", max_length=64, description="Empty: the engine's own run id names the run"
    )
    now: datetime | str = Field(description="ISO time with a timezone, for the run log")


class BeeWrite(BaseModel):
    """One staged batch to write: its table, its opaque ref and its size. No rows."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    table: str
    stage_ref: str
    row_count: int


class BeePromoteOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    # "unchanged": the figures are the active ones, so only the pointer's time of check moves.
    status: Literal["ready", "unchanged", "refused"]
    code: str = ""
    revision: str = ""
    writes: list[BeeWrite] = Field(default_factory=list)


class _Recorder:
    """Counts each upsert in publish's order and reports it as written. Writes nothing."""

    def ensure_tables(self, cfg: core.Config) -> None:
        return None

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> core.UpsertResult:
        return core.UpsertResult(created=len(rows))


def _refused(code: str) -> Completed[BeePromoteOutput]:
    return Completed[BeePromoteOutput](output=BeePromoteOutput(status="refused", code=code))


def _clock(value: datetime | str) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Check the gates, read each staged batch, and report the writes or the refusal code."""
    if not isinstance(node_input, BeePromoteInput):
        return Failed(
            error=WorkflowError(
                code="BEE_PROMOTE_NOT_CONFIGURED", message="This step needs a BEE intake"
            )
        )
    intake = node_input.intake
    if intake.status != "planned":
        return _refused(intake.code or "intake_discarded")
    if intake.export is None or not intake.revision or not intake.stage_refs:
        return _refused("intake_incomplete")
    if node_input.planned_against != node_input.active_revision:
        return _refused("active_revision_changed")
    if intake.revision == node_input.planned_against:
        # The same figures, collected again. The rows are there already, so none is rewritten.
        return Completed[BeePromoteOutput](
            output=BeePromoteOutput(status="unchanged", revision=intake.revision)
        )
    now = _clock(node_input.now)
    if now is None:
        return Failed(
            error=WorkflowError(code="BEE_PROMOTE_BAD_CLOCK", message="now needs a timezone")
        )
    cfg = core.load_config(core.DEFAULT_SPEC)
    org = context.current().auth.organization_id
    tables: dict[str, core.TableRows] = {}
    async with get_worker_db_context() as db:
        for name, ref in intake.stage_refs.items():
            try:
                rows = await bee_stage.read(
                    db,
                    organization_id=org,
                    stage_ref=UUID(ref),
                    revision=intake.revision,
                    table_name=name,
                    now=datetime.now(UTC),
                )
            except (ValueError, bee_stage.StageRefError) as exc:
                code = exc.code if isinstance(exc, bee_stage.StageRefError) else "STAGE_NOT_FOUND"
                return _refused(code)
            tables[name] = core.TableRows(rows=rows)
    cand = core.Candidate(
        revision=intake.revision,
        export=core.Export(
            export_id=intake.export.export_id,
            exported_at=intake.export.exported_at,
            permission_revision=intake.export.permission_revision,
            policy_version=intake.export.policy_version,
        ),
        tables=tables,
    )
    run_id = node_input.run_id or str(context.current().workflow_run_id)
    outcome = core.publish(cand, cfg, _Recorder(), now, run_id)
    if outcome.status != "promoted" or not outcome.log_written:
        return _refused(outcome.code or "write_plan_failed")
    writes = [
        BeeWrite(table=name, stage_ref=intake.stage_refs[name], row_count=len(out.rows))
        for name, out in tables.items()
    ]
    return Completed[BeePromoteOutput](
        output=BeePromoteOutput(status="ready", revision=intake.revision, writes=writes)
    )
