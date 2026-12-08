"""`betty.research.review_gate` - registration. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.betty_research_review_gate._handler import (
    ResearchReviewGateConfig,
    ResearchReviewGateInput,
    ResearchReviewGateOutput,
    handle,
)

register(
    NodeDefinition(
        id="betty.research.review_gate",
        version=1,
        name="Check research review coverage",
        category="betty",
        description=(
            "Allows a research review to continue only when every publishable finding "
            "was reviewed."
        ),
        kind="action",
        config_schema=ResearchReviewGateConfig,
        input_schema=ResearchReviewGateInput,
        output_schema=ResearchReviewGateOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchReviewGateOutput),
        ),
        effect_kind="pure",
        retry_guarantee="idempotent",
        handler=handle,
    )
)
