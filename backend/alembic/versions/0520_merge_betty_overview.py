"""Join Betty's migration head with the t3 Overview merge.

Betty already carries the Overview page (shipped with 1.132.0) and
joined its chain at `0519_merge_betty_v11340`; t3 joined the same
`0515_overview_page` chain at `0519_merge_overview` when the page
landed there (#590). This revision only joins the two heads into
one; it carries no operations of its own, and no table is created
a second time.

Revision ID: 0520_merge_betty_overview
Revises: 0519_merge_betty_v11340, 0519_merge_overview
Create Date: 2026-12-27
"""

revision: str = "0520_merge_betty_overview"
down_revision: tuple[str, str] = (
    "0519_merge_betty_v11340",
    "0519_merge_overview",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
