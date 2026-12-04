"""`research.analyse`: one draft finding per released observation that carries a figure."""

from pydantic import BaseModel, ConfigDict

from app.services import betty_research
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchAnalyseConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchAnalyseInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    observations: list[dict[str, object]]


class ResearchAnalyseOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, object]]


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchAnalyseInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_ANALYSE_NOT_CONFIGURED", message="This step needs observations"
            )
        )
    return Completed[ResearchAnalyseOutput](
        output=ResearchAnalyseOutput(findings=betty_research.analyse(node_input.observations))
    )
