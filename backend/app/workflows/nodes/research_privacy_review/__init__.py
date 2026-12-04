"""`research.privacy_review` - registration and nothing else. See `_handler.py` and `README.md`."""

from app.workflows._registry import register
from app.workflows.contracts.definition import NodeDefinition, Port
from app.workflows.nodes.research_privacy_review._handler import (
    ResearchPrivacyReviewConfig,
    ResearchPrivacyReviewInput,
    ResearchPrivacyReviewOutput,
    handle,
)

__all__ = ["ResearchPrivacyReviewOutput"]

register(
    NodeDefinition(
        id="research.privacy_review",
        version=1,
        name="Research privacy review",
        category="research",
        description="Release only verified findings through the research guard. Writes nothing.",
        kind="action",
        config_schema=ResearchPrivacyReviewConfig,
        input_schema=ResearchPrivacyReviewInput,
        output_schema=ResearchPrivacyReviewOutput,
        ports=(
            Port(id="in", label="In", kind="input", schema=None),
            Port(id="out", label="Out", kind="output", schema=ResearchPrivacyReviewOutput),
        ),
        effect_kind="write",
        retry_guarantee="at_least_once",
        handler=handle,
        spends_budget=False,
    )
)
