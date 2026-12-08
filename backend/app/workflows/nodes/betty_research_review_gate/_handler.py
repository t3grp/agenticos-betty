"""A deterministic fail-closed gate between model review and brief publication.

The model's approval alone is insufficient: the reviewed ID set must exactly
match the current verified, privacy-passing, valued findings from the server
publisher. This node reads only values already in the graph and never writes.
"""

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.workflows.contracts.results import Completed, NodeResult

_OPAQUE_ID = re.compile(
    r"^(?:[0-9a-f]{32,64}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$",
    re.I,
)


class ResearchReviewGateConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    reviewer: Literal["cross_checker", "privacy_reviewer"]


class ResearchReviewGateInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    findings: list[dict[str, Any]] = Field(default_factory=list)
    reviewed_finding_ids: list[str] = Field(default_factory=list)
    approved: bool = False


class ResearchReviewGateOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    approved: bool
    reason: Literal["approved", "review_declined", "review_incomplete", "no_publishable_findings"]


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, ResearchReviewGateConfig) or not isinstance(
        node_input, ResearchReviewGateInput
    ):
        from app.workflows.contracts.results import Failed, WorkflowError

        return Failed(
            error=WorkflowError(
                code="RESEARCH_REVIEW_NOT_CONFIGURED",
                message="This step needs a reviewer and bound review results",
                retryable=False,
            )
        )

    expected: set[str] = set()
    expected_count = 0
    for row in node_input.findings:
        if not (
            row.get("status") == "verified"
            and row.get("check_status") == "verified"
            and row.get("privacy_status") == "pass"
            and row.get("figure_status") == "value"
        ):
            continue
        row_id = row.get("row_id")
        if not isinstance(row_id, str) or not _OPAQUE_ID.fullmatch(row_id):
            return Completed[ResearchReviewGateOutput](
                output=ResearchReviewGateOutput(approved=False, reason="review_incomplete")
            )
        expected_count += 1
        expected.add(row_id.lower())

    if not expected:
        return Completed[ResearchReviewGateOutput](
            output=ResearchReviewGateOutput(approved=False, reason="no_publishable_findings")
        )
    if expected_count != len(expected):
        return Completed[ResearchReviewGateOutput](
            output=ResearchReviewGateOutput(approved=False, reason="review_incomplete")
        )
    reviewed = node_input.reviewed_finding_ids
    if (
        not node_input.approved
        or any(not isinstance(item, str) or not _OPAQUE_ID.fullmatch(item) for item in reviewed)
        or len(reviewed) != len({item.lower() for item in reviewed})
        or {item.lower() for item in reviewed} != expected
    ):
        return Completed[ResearchReviewGateOutput](
            output=ResearchReviewGateOutput(
                approved=False,
                reason="review_declined" if not node_input.approved else "review_incomplete",
            )
        )
    return Completed[ResearchReviewGateOutput](
        output=ResearchReviewGateOutput(approved=True, reason="approved")
    )
