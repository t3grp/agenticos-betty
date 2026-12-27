"""Join Betty's migration head with T3 v1.132.0 and its Overview page.

Betty's head `0501_merge_betty_v11310` carries upstream 1.131.0; the t3 head
`0515_overview_page` carries upstream 1.132.0 (rooms, statuses, the
approval reviewer), the deferred account-delete checks and the Overview
page. This revision only joins the two histories; it carries no
operations of its own. In the t3 chain, `0505_global_room` creates a
Global room in every qualifying organization with its members in it,
and downgrading `0502_rooms` deletes every room and its messages, so a
verified backup remains a deploy-stage gate, as usual.

Revision ID: 0516_merge_betty_v11320
Revises: 0501_merge_betty_v11310, 0515_overview_page
"""

revision: str = "0516_merge_betty_v11320"
down_revision: tuple[str, str] = (
    "0501_merge_betty_v11310",
    "0515_overview_page",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
