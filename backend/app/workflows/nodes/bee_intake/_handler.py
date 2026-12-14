"""`bee.intake`: check a staged BEE payload with the importer's checks and stage each table's rows.

The run input holds only the payload's opaque ref, staged beforehand through the org-authorized
ingress (`app.services.bee_stage.stage_payload`). This node reads that payload under the run's own
organization, runs the importer's checks on it, and stages each table's rows under refs. A failed
check is a `discarded` output with its code. The output and every error carry codes, counts and refs
only: no row, and no field of the payload, leaves this node.
"""

import itertools
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.db.session import get_worker_db_context
from app.services import bee_import as core
from app.services import bee_stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class BeeIntakeConfig(BaseModel):
    """No settings: the table spec is the one packaged with the importer."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class BeeIntakeInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    payload_ref: str = Field(
        min_length=1, max_length=64, description="The staged payload's opaque ref"
    )
    checked_at: datetime | str = Field(
        description="ISO time with a timezone: the clock for the export and permission age checks"
    )


class BeeExport(BaseModel):
    """The export a staged candidate came from: what the run log and the pointer record."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    export_id: str
    exported_at: str
    permission_revision: str
    policy_version: str


class BeeIntakeOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["planned", "discarded"]
    code: str = ""
    revision: str = ""
    export: BeeExport | None = None
    counts: dict[str, dict[str, int]] = Field(default_factory=dict)
    # Keyed by table name, which the pipeline's tables define, so the graph cannot name each value
    # statically; a writer's `stage_ref` is checked as a string when the run reaches it.
    stage_refs: dict[str, Any] = Field(
        default_factory=dict, description="Table name to the opaque ref of its staged rows"
    )


class _Payload:
    """The BEE source over the payload. A page is the one whose predecessor names its cursor."""

    def __init__(self, catalog: dict[str, Any], pages: dict[str, list[dict[str, Any]]]):
        self._catalog = catalog
        self._pages = pages

    def catalog(self) -> dict[str, Any]:
        return self._catalog

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]:
        pages = self._pages.get(f"{dataset}|{market}", [])
        if cursor is None:
            found = pages[0] if pages else None
        else:
            found = next(
                (
                    nxt
                    for prev, nxt in itertools.pairwise(pages)
                    if prev.get("next_cursor") == cursor
                ),
                None,
            )
        if found is None:
            raise core.Discard("partial_page", f"{dataset}/{market}: no page for this cursor")
        return found


class _PayloadShape(BaseModel):
    """The shape the importer reads. Validated here so a malformed payload is a code, not a dump."""

    model_config = ConfigDict(extra="forbid")

    catalog: dict[str, Any]
    pages: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


def plan_candidate(
    payload: _PayloadShape, checked: datetime
) -> core.Candidate | core.Discard | core.BeeError:
    """The importer's checks on the payload, in memory. Nothing is stored here."""
    cfg = core.load_config(core.DEFAULT_SPEC)
    try:
        return core.stage(_Payload(payload.catalog, payload.pages), cfg, checked)
    except (core.Discard, core.BeeError) as exc:
        return exc


def _clock(value: datetime | str) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def _refused(code: str) -> Failed:
    return Failed(error=WorkflowError(code=code, message="The staged payload cannot be used"))


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Read the staged payload, check it, stage its rows, and report the refs or the discard code."""
    if not isinstance(node_input, BeeIntakeInput):
        return Failed(
            error=WorkflowError(
                code="BEE_INTAKE_NOT_CONFIGURED", message="This step needs a staged payload"
            )
        )
    checked = _clock(node_input.checked_at)
    if checked is None:
        return Failed(
            error=WorkflowError(code="BEE_INTAKE_BAD_CLOCK", message="checked_at needs a timezone")
        )
    # Expiry of staged batches is judged on the server's clock; the caller's checked_at is only the
    # evidence time for the export and permission-age checks.
    server_now = datetime.now(UTC)
    run = context.current()
    async with get_worker_db_context() as db:
        try:
            if node_input.payload_ref == "latest":
                # A scheduled tick names no ref: claim the newest staged payload,
                # or fail closed when the producer staged nothing fresh.
                raw = await bee_stage.read_latest_payload(
                    db, organization_id=run.auth.organization_id, now=server_now
                )
            else:
                try:
                    ref = uuid.UUID(node_input.payload_ref)
                except ValueError:
                    return _refused("STAGE_NOT_FOUND")
                raw = await bee_stage.read_payload(
                    db, organization_id=run.auth.organization_id, stage_ref=ref, now=server_now
                )
        except bee_stage.StageRefError as exc:
            return _refused(exc.code)
        try:
            shape = _PayloadShape.model_validate(raw)
        except ValidationError:
            return _refused("BEE_PAYLOAD_MALFORMED")
        planned = plan_candidate(shape, checked)
        if isinstance(planned, (core.Discard, core.BeeError)):
            return Completed[BeeIntakeOutput](
                output=BeeIntakeOutput(status="discarded", code=planned.code)
            )
        refs: dict[str, str] = {}
        for name, out in planned.tables.items():
            staged = await bee_stage.stage(
                db,
                organization_id=run.auth.organization_id,
                revision=planned.revision,
                table_name=name,
                rows=out.rows,
                now=server_now,
            )
            refs[name] = str(staged)
    counts = {
        name: {
            "records": out.records,
            "filtered": out.filtered,
            "type_filtered": out.type_filtered,
            "rows": len(out.rows),
        }
        for name, out in planned.tables.items()
    }
    export = BeeExport(
        export_id=planned.export.export_id,
        exported_at=planned.export.exported_at,
        permission_revision=planned.export.permission_revision,
        policy_version=planned.export.policy_version,
    )
    return Completed[BeeIntakeOutput](
        output=BeeIntakeOutput(
            status="planned",
            revision=planned.revision,
            export=export,
            counts=counts,
            stage_refs=refs,
        )
    )
