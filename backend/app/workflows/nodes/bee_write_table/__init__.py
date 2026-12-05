"""`bee.write_table` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_write_table._handler import (
    BeeWriteTableConfig,
    BeeWriteTableInput,
    BeeWriteTableOutput,
    check_resources,
    handle,
)

__all__ = ["BeeWriteTableOutput"]

register(
    NodeDefinition(
        id="bee.write_table",
        version=1,
        name="BEE write table",
        category="bee",
        description="Upsert one staged BEE batch into its pinned table, row by row.",
        kind="action",
        config_schema=BeeWriteTableConfig,
        input_schema=BeeWriteTableInput,
        output_schema=BeeWriteTableOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeWriteTableOutput),
        ),
        effect_kind="write",
        retry_guarantee="idempotent",
        handler=handle,
        spends_budget=False,
        scopes=frozenset({"tables:read", "tables:write"}),
        resource_check=check_resources,
    )
)
