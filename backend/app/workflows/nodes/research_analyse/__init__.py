"""`research.analyse` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_analyse._handler import (
    ResearchAnalyseConfig,
    ResearchAnalyseInput,
    ResearchAnalyseOutput,
    check_resources,
    handle,
)

__all__ = ["ResearchAnalyseOutput"]

register(
    NodeDefinition(
        id="research.analyse",
        version=1,
        name="Research analyse",
        category="research",
        description="Draft one finding per released observation with a figure. Writes nothing.",
        kind="action",
        config_schema=ResearchAnalyseConfig,
        input_schema=ResearchAnalyseInput,
        output_schema=ResearchAnalyseOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchAnalyseOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=True,
        resource_check=check_resources,
    )
)
