"""Join Betty's migration head with T3 v1.133.0.

Betty's head `0516_merge_betty_v11320` carries upstream 1.132.0 and the
Overview page; the t3 head `0516_merge_t3_v11330` carries upstream
1.133.0 (`0513_feishu_channel`, `0514_skill_github_sources`,
`0515_document_groups`). The two 0516 revisions are distinct ids on
parallel branches, so this revision only joins the two histories into
one head; it carries no operations of its own. Note the upstream steps
are not all freely reversible: the `0513_feishu_channel` downgrade
refuses to discard Feishu bindings and bots (remove them first), and
the `0514_skill_github_sources` downgrade drops the GitHub links and
recorded commits while keeping the skills, so a verified backup
remains a deploy-stage gate, as usual.

Revision ID: 0517_merge_betty_v11330
Revises: 0516_merge_betty_v11320, 0516_merge_t3_v11330
"""

revision: str = "0517_merge_betty_v11330"
down_revision: tuple[str, str] = (
    "0516_merge_betty_v11320",
    "0516_merge_t3_v11330",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
