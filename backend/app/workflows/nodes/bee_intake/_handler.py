"""`bee.intake`: validate a BEE Wave 1 export and stage its rows under opaque refs.

The payload is the BEE catalog and its pages, as the importer reads them. The checks are the
importer's own (`app.services.bee_import`). A failed check is a `discarded` output with its code,
so a branch can route it. A planned export is staged per table through `app.services.bee_stage`,
and the output carries only the refs and counts: no row is returned in an output, error or log.
"""

import itertools
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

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

    checked_at: str = Field(
        min_length=1,
        description="ISO time with a timezone: the clock for the export and permission age checks",
    )
    catalog: dict[str, Any]
    pages: dict[str, list[dict[str, Any]]] = Field(
        default_factory=dict,
        description="Keyed 'dataset|market'; each entry is one page body, in traversal order",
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
    stage_refs: dict[str, str] = Field(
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


def plan_candidate(
    node_input: BeeIntakeInput, checked: datetime
) -> core.Candidate | core.Discard | core.BeeError:
    """The importer's checks on the payload, in memory. Nothing is stored here."""
    cfg = core.load_config(core.DEFAULT_SPEC)
    try:
        return core.stage(_Payload(node_input.catalog, node_input.pages), cfg, checked)
    except (core.Discard, core.BeeError) as exc:
        return exc


def _clock(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Stage a planned export per table and report the refs, or the code that discarded it."""
    if not isinstance(node_input, BeeIntakeInput):
        return Failed(
            error=WorkflowError(
                code="BEE_INTAKE_NOT_CONFIGURED", message="This step needs a BEE payload"
            )
        )
    checked = _clock(node_input.checked_at)
    if checked is None:
        return Failed(
            error=WorkflowError(code="BEE_INTAKE_BAD_CLOCK", message="checked_at needs a timezone")
        )
    try:
        planned = plan_candidate(node_input, checked)
    except OSError, ValueError:
        return Failed(
            error=WorkflowError(
                code="BEE_SPEC_UNAVAILABLE", message="The packaged table spec did not load"
            )
        )
    if isinstance(planned, (core.Discard, core.BeeError)):
        return Completed[BeeIntakeOutput](
            output=BeeIntakeOutput(status="discarded", code=planned.code)
        )
    org = context.current().auth.organization_id
    refs: dict[str, str] = {}
    async with get_worker_db_context() as db:
        for name, out in planned.tables.items():
            ref = await bee_stage.stage(
                db,
                organization_id=org,
                revision=planned.revision,
                table_name=name,
                rows=out.rows,
                now=checked,
            )
            refs[name] = str(ref)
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
