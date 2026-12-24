"""Join Betty's migration head with the Overview page from t3.

`0501_overview_page` comes from t3 before its next release sync. This
revision only joins the two histories; it carries no operations of its
own. Overview adds three empty tables and touches no existing rows.

Revision ID: 0502_merge_betty_overview
Revises: 0501_merge_betty_v11310, 0501_overview_page
"""

revision: str = "0502_merge_betty_overview"
down_revision: tuple[str, str] = (
    "0501_merge_betty_v11310",
    "0501_overview_page",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
