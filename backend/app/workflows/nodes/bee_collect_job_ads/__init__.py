"""`bee.collect_job_ads` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.bee_collect_job_ads._handler import BeeCollectJobAdsOutput, handle

__all__ = ["BeeCollectJobAdsOutput"]

register(
    NodeDefinition(
        id="bee.collect_job_ads",
        version=1,
        name="BEE collect job ads",
        category="bee",
        description="Count the job ads open on MyCareersFuture by role and level.",
        kind="action",
        config_schema=None,
        input_schema=None,
        output_schema=BeeCollectJobAdsOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=BeeCollectJobAdsOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
