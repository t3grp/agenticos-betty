"""`research.cross_check` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_cross_check._handler import (
    ResearchCrossCheckConfig,
    ResearchCrossCheckInput,
    ResearchCrossCheckOutput,
    check_resources,
    handle,
)

__all__ = ["ResearchCrossCheckOutput"]

register(
    NodeDefinition(
        id="research.cross_check",
        version=1,
        name="Research cross-check",
        category="research",
        description="Recheck each finding against its own observation. Writes nothing.",
        kind="action",
        config_schema=ResearchCrossCheckConfig,
        input_schema=ResearchCrossCheckInput,
        output_schema=ResearchCrossCheckOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchCrossCheckOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=True,
        resource_check=check_resources,
    )
)
