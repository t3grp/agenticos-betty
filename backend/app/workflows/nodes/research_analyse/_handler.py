"""`research.analyse`: the analyst role. A model drafts findings from the released observations.

The analyst is a model step on its own profile. It sees each observation's id, count, figure and
unit, and nothing else. Its answer is kept only where it cites a released observation and states
that observation's own count; the rest is dropped. Findings are staged by ref, never returned.
"""

import json
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.spec import AgentSpec
from app.core.permissions import AuthContext
from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services import betty_research as research
from app.services import betty_research_stage as stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes import _model_step

NAME = "Research analyst"
_INSTRUCTIONS = (
    "You are the analyst. For each observation you are given, draft one finding that states its "
    "figure in one plain sentence. Cite the observation by its observation_id and copy its count "
    "exactly. Write no names and no quantities in the sentence beyond the figure itself."
)
FINDINGS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "observation_id": {"type": "string"},
                    "claim": {"type": "string"},
                    "figure": {"type": "number"},
                    "n": {"type": "integer"},
                    "unit": {"type": "string"},
                },
                "required": ["observation_id", "claim", "figure", "n", "unit"],
            },
        }
    },
    "required": ["findings"],
}


class ResearchAnalyseConfig(_model_step.ModelStepConfig):
    """The analyst's model profile. It must differ from the cross-checker's."""


class ResearchAnalyseInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    upstream_status: Literal["ok", "refused"]
    upstream_code: str = ""
    stage_ref: str


class ResearchAnalyseOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "refused"]
    code: str = ""
    stage_ref: str = ""
    counts: dict[str, int] = {}


def spec_for(config: ResearchAnalyseConfig) -> AgentSpec:
    return _model_step.spec_for(
        config, name=NAME, instructions=_INSTRUCTIONS, output_schema=FINDINGS_SCHEMA
    )


async def check_resources(
    db: AsyncSession, ctx: AuthContext, config: BaseModel
) -> list[tuple[str, str]]:
    """Refuse a model the graph's author may not use."""
    if not isinstance(config, ResearchAnalyseConfig):
        return []
    return await _model_step.problems(db, ctx, spec_for(config))


def minimal_observations(released: list[dict[str, object]]) -> list[dict[str, object]]:
    """Only the fields the analyst needs: no source, country or metric text is sent."""
    return [
        {
            "observation_id": row["row_id"],
            "n": row.get("n"),
            "figure": row.get("raw_value"),
            "unit": row.get("unit"),
        }
        for row in research.value_observations(released).values()
    ]


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, ResearchAnalyseConfig) or not isinstance(
        node_input, ResearchAnalyseInput
    ):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_ANALYSE_NOT_CONFIGURED", message="This step needs a model and rows"
            )
        )
    if node_input.upstream_status != "ok":
        return Completed[ResearchAnalyseOutput](
            output=ResearchAnalyseOutput(
                status="refused", code=node_input.upstream_code or "upstream_refused"
            )
        )
    now = datetime.now(UTC)
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            released = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.stage_ref,
                table=research.STAGE_RELEASED,
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return Completed[ResearchAnalyseOutput](
                output=ResearchAnalyseOutput(status="refused", code=exc.code)
            )
    observations = minimal_observations(released)
    if not observations:
        # Nothing the guard released carries a figure: refuse with a code, so the chain withholds
        # cleanly rather than passing on a stage ref that was never written.
        return Completed[ResearchAnalyseOutput](
            output=ResearchAnalyseOutput(status="refused", code="NO_RELEASED_OBSERVATIONS")
        )
    answer = await _model_step.ask(
        config, spec_for(config), json.dumps({"observations": observations})
    )
    if isinstance(answer, Failed):
        return answer
    if answer.structured is None:
        return Failed(
            error=WorkflowError(
                code="STRUCTURED_OUTPUT_MISMATCH",
                message="The analyst answered in text, not with findings",
            )
        )
    findings = research.analyst_findings(answer.structured.get("findings", []), released)
    async with get_worker_db_context() as db:
        ref = await stage.stage_rows(
            db, organization_id=org, table=research.STAGE_FINDINGS, rows=findings, now=now
        )
    return Completed[ResearchAnalyseOutput](
        output=ResearchAnalyseOutput(
            status="ok",
            stage_ref=ref,
            counts={
                "findings": len(findings),
                "answered": len(answer.structured.get("findings", [])),
            },
        )
    )
