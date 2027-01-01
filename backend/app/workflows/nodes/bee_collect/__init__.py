"""`bee.collect` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_collect._handler import BeeCollectOutput, handle

__all__ = ["BeeCollectOutput"]

register(
    NodeDefinition(
        id="bee.collect",
        version=1,
        name="BEE collect",
        category="bee",
        description="Fetch the approved official statistics and stage them for the intake.",
        kind="action",
        config_schema=None,
        input_schema=None,
        output_schema=BeeCollectOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeCollectOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
