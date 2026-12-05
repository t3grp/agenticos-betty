"""`bee.read_pointer` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_read_pointer._handler import (
    BeeReadPointerConfig,
    BeeReadPointerInput,
    BeeReadPointerOutput,
    check_resources,
    handle,
)

__all__ = ["BeeReadPointerOutput"]

register(
    NodeDefinition(
        id="bee.read_pointer",
        version=1,
        name="BEE read pointer",
        category="bee",
        description="Read the active revision of the BEE sync table. Writes nothing.",
        kind="action",
        config_schema=BeeReadPointerConfig,
        input_schema=BeeReadPointerInput,
        output_schema=BeeReadPointerOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeReadPointerOutput),
        ),
        effect_kind="read",
        retry_guarantee="idempotent",
        handler=handle,
        spends_budget=False,
        resource_check=check_resources,
    )
)
