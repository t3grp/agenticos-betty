"""`bee.intake` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_intake._handler import (
    BeeIntakeConfig,
    BeeIntakeInput,
    BeeIntakeOutput,
    handle,
)

__all__ = ["BeeIntakeOutput"]

register(
    NodeDefinition(
        id="bee.intake",
        version=1,
        name="BEE intake",
        category="bee",
        description="Validate a BEE Wave 1 export and stage its rows. Writes nothing.",
        kind="action",
        config_schema=BeeIntakeConfig,
        input_schema=BeeIntakeInput,
        output_schema=BeeIntakeOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeIntakeOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
