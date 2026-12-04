"""`bee.intake`: validate a BEE Wave 1 export and stage its rows. It writes nothing.

The payload is the BEE catalog and its pages, as the importer reads them. The
checks are the importer's own (`app.services.bee_import`): manifest, page shape
and identity, revision, counts, the Wave 1 allowlist and the source policy gate.
A failed check comes out as a `discarded` result with its code, not as a node
failure, so a branch can route it. Promotion is a separate step with its own
gates; this node never calls a writer.
"""

import itertools
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services import bee_import as core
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
    rows: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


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


def _discarded(code: str) -> Completed[BeeIntakeOutput]:
    return Completed[BeeIntakeOutput](output=BeeIntakeOutput(status="discarded", code=code))


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Stage the export in memory and report its plan, or the code that discarded it."""
    if not isinstance(node_input, BeeIntakeInput):
        return Failed(
            error=WorkflowError(
                code="BEE_INTAKE_NOT_CONFIGURED", message="This step needs a BEE payload"
            )
        )
    try:
        checked = datetime.fromisoformat(node_input.checked_at)
    except ValueError:
        checked = None
    if checked is None or checked.tzinfo is None:
        return Failed(
            error=WorkflowError(code="BEE_INTAKE_BAD_CLOCK", message="checked_at needs a timezone")
        )
    try:
        cfg = core.load_config(core.DEFAULT_SPEC)
    except OSError, ValueError:
        return Failed(
            error=WorkflowError(
                code="BEE_SPEC_UNAVAILABLE", message="The packaged table spec did not load"
            )
        )
    try:
        cand = core.stage(_Payload(node_input.catalog, node_input.pages), cfg, checked)
    except core.Discard as exc:
        return _discarded(exc.code)
    except core.BeeError as exc:
        return _discarded(exc.code)
    counts = {
        name: {
            "records": out.records,
            "filtered": out.filtered,
            "type_filtered": out.type_filtered,
            "rows": len(out.rows),
        }
        for name, out in cand.tables.items()
    }
    rows = {name: out.rows for name, out in cand.tables.items()}
    export = BeeExport(
        export_id=cand.export.export_id,
        exported_at=cand.export.exported_at,
        permission_revision=cand.export.permission_revision,
        policy_version=cand.export.policy_version,
    )
    return Completed[BeeIntakeOutput](
        output=BeeIntakeOutput(
            status="planned",
            revision=cand.revision,
            export=export,
            counts=counts,
            rows=rows,
        )
    )
