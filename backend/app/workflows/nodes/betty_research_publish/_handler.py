"""`betty.research.publish`: the research guard as a workflow step (#222).

Thin wrapper over app.services.betty_research_publish. Config names the kind. Input is the
candidate rows and, for a brief, the stored findings it cites. Output is ONLY the storable rows
the guard returns. A guard error becomes a failed step, so nothing downstream writes or notifies.
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services import betty_research_guard as guard
from app.services.betty_research_publish import publish
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchPublishConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    kind: Literal["finding", "brief"]
    stamp: bool = Field(default=True, description="True for new rows; False to re-review stored rows")


class ResearchPublishInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rows: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    findings: list[dict[str, Any]] = Field(
        default_factory=list, max_length=200, description="Brief only: the stored findings it cites"
    )


class ResearchPublishOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rows: list[dict[str, Any]] = Field(default_factory=list)


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, ResearchPublishConfig) or not isinstance(
        node_input, ResearchPublishInput
    ):
        return Failed(error=WorkflowError(code="RESEARCH_PUBLISH_NOT_CONFIGURED",
                                          message="This step needs a kind and candidate rows"))
    try:
        rows = publish(
            node_input.rows,
            kind=config.kind,
            findings=node_input.findings,
            stamp=config.stamp,
        )
    except guard.ResearchGuardError as exc:
        return Failed(error=WorkflowError(code=exc.code, message=exc.message))
    return Completed[ResearchPublishOutput](output=ResearchPublishOutput(rows=rows))
