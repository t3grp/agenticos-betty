"""Join Betty's applied migration head with upstream T3 v1.125.0.

Betty's head `0436_merge_t3_v11200` is the deployed 1.120.0 chain; the
t3 head `0468_merge_t3_v11232` carries upstream 1.121.0-1.125.0 plus the
T3 overlay. This revision only joins the two histories; it carries no
operations of its own. The upstream revisions that rewrite the
notification event-type CHECKs (`0436_table_column_fills`,
`0441_memory_inbox_and_objects`) keep the fork event types
(`approval_expired`, `room_mention`, `room_thread_reply`,
`invitation_received`) in both their before and after lists, and none
of them touches the `whatsapp_personal` exposure surface, so fork rows
survive the upgrade untouched.

Revision ID: 0469_merge_t3_v11250
Revises: 0436_merge_t3_v11200, 0468_merge_t3_v11232
"""

revision: str = "0469_merge_t3_v11250"
down_revision: tuple[str, str] = (
    "0436_merge_t3_v11200",
    "0468_merge_t3_v11232",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
