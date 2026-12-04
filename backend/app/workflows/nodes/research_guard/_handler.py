"""`research.guard`: the research guard over observation rows. Publishes only what it releases.

Held names are loaded server-side by the guard. A row it blocks is dropped and counted; a row it
withholds stays with no figure. A guard error refuses the whole batch: nothing is released.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.services import betty_research_guard as guard
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchGuardConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchGuardInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rows: list[dict[str, object]]


class ResearchGuardOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "refused"]
    code: str = ""
    rows: list[dict[str, object]] = []
    dropped: int = 0


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchGuardInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_GUARD_NOT_CONFIGURED", message="This step needs observation rows"
            )
        )
    try:
        released = guard.publish_research_rows(node_input.rows, kind="observation")
    except guard.ResearchGuardError:
        return Completed[ResearchGuardOutput](
            output=ResearchGuardOutput(status="refused", code="guard_error")
        )
    return Completed[ResearchGuardOutput](
        output=ResearchGuardOutput(
            status="ok",
            rows=released,
            dropped=len(node_input.rows) - len(released),
        )
    )
