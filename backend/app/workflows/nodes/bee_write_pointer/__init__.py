"""`bee.write_pointer` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_write_pointer._handler import (
    BeeWritePointerConfig,
    BeeWritePointerInput,
    BeeWritePointerOutput,
    check_resources,
    handle,
)

__all__ = ["BeeWritePointerOutput"]

register(
    NodeDefinition(
        id="bee.write_pointer",
        version=1,
        name="BEE write pointer",
        category="bee",
        description="Record the BEE run log and move the active-revision pointer, last.",
        kind="action",
        config_schema=BeeWritePointerConfig,
        input_schema=BeeWritePointerInput,
        output_schema=BeeWritePointerOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeWritePointerOutput),
        ),
        effect_kind="write",
        retry_guarantee="idempotent",
        handler=handle,
        spends_budget=False,
        scopes=frozenset({"tables:read", "tables:write"}),
        resource_check=check_resources,
    )
)
