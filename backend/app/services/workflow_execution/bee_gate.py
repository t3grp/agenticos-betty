"""Execution-time gate for the synthetic BEE nodes (#245).

The BEE flag is read once when the node registry loads, so it is process-wide.
This gate narrows what that flag exposes: a `bee.*` node runs only for the one
pinned organization, only for a real-mode run started by the API or by the
workflow's own schedule. Every other run - another organization, a table
trigger, a webhook, a test run - fails the node with a code and never reaches
the handler. Research nodes are not gated here;
they stay behind their own flag.
"""

import os
from uuid import UUID

from app.db.models.workflow_run import WorkflowRunMode, WorkflowRunTrigger

BEE_NODE_PREFIX = "bee."
BEE_FLAG = "BETTY_BEE_WORKFLOWS_ENABLED"
BEE_ORG_ENV = "BETTY_BEE_ORGANIZATION_ID"

REFUSED_FLAG_OFF = "BEE_NODE_DISABLED"
REFUSED_ORGANIZATION = "BEE_NODE_ORGANIZATION_NOT_PERMITTED"
REFUSED_TRIGGER = "BEE_NODE_TRIGGER_NOT_PERMITTED"
REFUSED_MODE = "BEE_NODE_MODE_NOT_PERMITTED"


def _pinned_organization() -> UUID | None:
    try:
        return UUID(os.environ.get(BEE_ORG_ENV, ""))
    except ValueError:
        return None


def bee_refusal(
    node_id: str, *, run_organization_id: UUID, triggered_by: str, mode: str
) -> str | None:
    """The refusal code for running `node_id` in this run, or None when it may run."""
    if not node_id.startswith(BEE_NODE_PREFIX):
        return None
    if os.environ.get(BEE_FLAG) != "1":
        return REFUSED_FLAG_OFF
    if run_organization_id != _pinned_organization():
        return REFUSED_ORGANIZATION
    if triggered_by not in (WorkflowRunTrigger.API.value, WorkflowRunTrigger.SCHEDULE.value):
        return REFUSED_TRIGGER
    if mode != WorkflowRunMode.REAL.value:
        return REFUSED_MODE
    return None
