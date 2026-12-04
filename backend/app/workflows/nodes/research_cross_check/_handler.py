"""`research.cross_check`: recompute each finding from its own observation. Writes nothing."""

from pydantic import BaseModel, ConfigDict

from app.services import betty_research
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchCrossCheckConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchCrossCheckInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, object]]
    observations: list[dict[str, object]]


class ResearchCrossCheckOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, object]]


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchCrossCheckInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_CROSS_CHECK_NOT_CONFIGURED",
                message="This step needs findings and observations",
            )
        )
    checked = betty_research.cross_check(node_input.findings, node_input.observations)
    return Completed[ResearchCrossCheckOutput](output=ResearchCrossCheckOutput(findings=checked))
