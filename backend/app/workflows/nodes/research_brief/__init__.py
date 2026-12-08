"""`research.brief` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_brief._handler import (
    ResearchBriefConfig,
    ResearchBriefInput,
    ResearchBriefOutput,
    handle,
)

__all__ = ["ResearchBriefOutput"]

register(
    NodeDefinition(
        id="research.brief",
        version=1,
        name="Research brief",
        category="research",
        description="Draft one brief over the released findings, through the research guard. Writes nothing.",
        kind="action",
        config_schema=ResearchBriefConfig,
        input_schema=ResearchBriefInput,
        output_schema=ResearchBriefOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchBriefOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
