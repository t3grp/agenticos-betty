"""`betty.research.publish` - registration. The adapter decides; see `_handler.py`."""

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
        description=(
            "Recomputes findings and their review fingerprint, or publishes a brief only when the "
            "current findings still match the reviewed snapshot."
        ),
        kind="action",
        config_schema=ResearchPublishConfig,
        input_schema=ResearchPublishInput,
        output_schema=ResearchPublishOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchPublishOutput),
        ),
        effect_kind="pure",
        retry_guarantee="none",
        handler=handle,
    )
)
