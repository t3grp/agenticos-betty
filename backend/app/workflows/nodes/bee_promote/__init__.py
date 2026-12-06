"""`bee.promote` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_promote._handler import (
    BeePromoteConfig,
    BeePromoteInput,
    BeePromoteOutput,
    handle,
)

__all__ = ["BeePromoteOutput"]

register(
    NodeDefinition(
        id="bee.promote",
        version=1,
        name="BEE promote plan",
        category="bee",
        description="Plan the ordered writes that publish a planned BEE intake. Writes nothing.",
        kind="action",
        config_schema=BeePromoteConfig,
        input_schema=BeePromoteInput,
        output_schema=BeePromoteOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeePromoteOutput),
        ),
        effect_kind="read",
        retry_guarantee="idempotent",
        handler=handle,
        spends_budget=False,
    )
)
