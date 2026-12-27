"""Join Betty's applied migration head with T3 v1.126.0.

Betty's head `0469_merge_t3_v11250` is the deployed 1.125.0 chain; the
t3 head `0492_merge_t3_v11260` carries upstream 1.126.0 plus the T3
overlay (routine check gate, trace project, app project filing, MCP
field templates, tool-call UI visibility). This revision only joins
the two histories; it carries no operations of its own. None of the
1.126.0 revisions rewrites a CHECK constraint, so the fork
notification event types (`approval_expired`, `room_mention`,
`room_thread_reply`, `invitation_received`) and the
`whatsapp_personal` exposure surface are untouched, and fork rows
survive the upgrade as they are.

Revision ID: 0493_merge_betty_v11260
Revises: 0469_merge_t3_v11250, 0492_merge_t3_v11260
"""

revision: str = "0493_merge_betty_v11260"
down_revision: tuple[str, str] = (
    "0469_merge_t3_v11250",
    "0492_merge_t3_v11260",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
