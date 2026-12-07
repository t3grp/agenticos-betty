"""`research.intake` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_intake._handler import (
    ResearchIntakeConfig,
    ResearchIntakeInput,
    ResearchIntakeOutput,
    handle,
)

__all__ = ["ResearchIntakeOutput"]

register(
    NodeDefinition(
        id="research.intake",
        version=1,
        name="Research intake",
        category="research",
        description="Stage a research payload's observation rows under a ref. Writes no table.",
        kind="action",
        config_schema=ResearchIntakeConfig,
        input_schema=ResearchIntakeInput,
        output_schema=ResearchIntakeOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchIntakeOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
