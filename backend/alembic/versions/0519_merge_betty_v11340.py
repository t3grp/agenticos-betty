"""Join Betty's migration head with T3 v1.134.0.

Betty's head ``0517_merge_betty_v11330`` carries upstream 1.133.0 and
the Overview page; the t3 head ``0518_merge_t3_v11340`` carries
upstream 1.134.0 (``0516_tool_approval_judge``,
``0517_mcp_identity``). This revision only joins the two histories
into one head; it carries no operations of its own. Note the upstream
steps are not all freely reversible: the ``0516_tool_approval_judge``
downgrade stops while a judge's refusal is recorded, and the
``0517_mcp_identity`` downgrade drops the identity signing keys, so a
verified backup remains a deploy-stage gate, as usual.

Revision ID: 0519_merge_betty_v11340
Revises: 0517_merge_betty_v11330, 0518_merge_t3_v11340
Create Date: 2026-12-27
"""

revision: str = "0519_merge_betty_v11340"
down_revision: tuple[str, str] = (
    "0517_merge_betty_v11330",
    "0518_merge_t3_v11340",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
