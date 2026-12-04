"""`research.brief`: one draft brief over the released findings, through the research guard."""

from pydantic import BaseModel, ConfigDict

from app.services import betty_research
from app.services import betty_research_guard as guard
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchBriefConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchBriefInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, object]]


class ResearchBriefOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: str
    code: str = ""
    briefs: list[dict[str, object]] = []


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchBriefInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_BRIEF_NOT_CONFIGURED", message="This step needs findings"
            )
        )
    drafts = betty_research.brief(node_input.findings)
    if not drafts:
        return Completed[ResearchBriefOutput](output=ResearchBriefOutput(status="ok"))
    by_id = {str(row["row_id"]): row for row in node_input.findings}
    try:
        released = guard.publish_research_rows(drafts, kind="brief", findings_by_id=by_id)
    except guard.ResearchGuardError:
        return Completed[ResearchBriefOutput](
            output=ResearchBriefOutput(status="refused", code="guard_error")
        )
    return Completed[ResearchBriefOutput](output=ResearchBriefOutput(status="ok", briefs=released))
