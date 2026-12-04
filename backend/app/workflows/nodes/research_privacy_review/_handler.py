"""`research.privacy_review`: release only verified findings through the research guard."""

from pydantic import BaseModel, ConfigDict

from app.services import betty_research_guard as guard
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchPrivacyReviewConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchPrivacyReviewInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, object]]


class ResearchPrivacyReviewOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: str
    code: str = ""
    findings: list[dict[str, object]] = []
    dropped: int = 0


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchPrivacyReviewInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_PRIVACY_NOT_CONFIGURED", message="This step needs findings"
            )
        )
    verified = [row for row in node_input.findings if row.get("status") == "verified"]
    try:
        released = guard.publish_research_rows(verified, kind="finding")
    except guard.ResearchGuardError:
        return Completed[ResearchPrivacyReviewOutput](
            output=ResearchPrivacyReviewOutput(status="refused", code="guard_error")
        )
    return Completed[ResearchPrivacyReviewOutput](
        output=ResearchPrivacyReviewOutput(
            status="ok",
            findings=released,
            dropped=len(node_input.findings) - len(released),
        )
    )
