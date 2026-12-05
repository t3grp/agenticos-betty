"""`research.guard` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_guard._handler import (
    ResearchGuardConfig,
    ResearchGuardInput,
    ResearchGuardOutput,
    handle,
)

__all__ = ["ResearchGuardOutput"]

register(
    NodeDefinition(
        id="research.guard",
        version=1,
        name="Research guard",
        category="research",
        description="Release observation rows through the research privacy guard. Writes nothing.",
        kind="action",
        config_schema=ResearchGuardConfig,
        input_schema=ResearchGuardInput,
        output_schema=ResearchGuardOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchGuardOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
