"""`betty.research.publish` - registration. The guard decides; see `_handler.py`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.betty_research_publish._handler import (
    ResearchPublishConfig,
    ResearchPublishInput,
    ResearchPublishOutput,
    handle,
)

register(
    NodeDefinition(
        id="betty.research.publish",
        version=1,
        name="Publish research rows (guard)",
        category="betty",
        description="Runs the research guard on candidate findings or briefs; returns only the rows it lets through.",
        kind="action",
        config_schema=ResearchPublishConfig,
        input_schema=ResearchPublishInput,
        output_schema=ResearchPublishOutput,
        ports=(Port(id="in", label="In", kind="input", schema=None),),
        effect_kind="pure",
        retry_guarantee="none",
        handler=handle,
    )
)
