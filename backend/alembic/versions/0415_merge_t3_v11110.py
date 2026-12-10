"""Join the fork's 1.108.0 head with t3's 1.111.0 head.

Betty's `0412_merge_t3_v11080` joins the BEE/WhatsApp branch with
upstream's 1.108.0 head; t3's `0414_merge_t3_v11100` joins the
1.109.0-1.110.0 history with the same 1.108.0 head. This merge
preserves both parent revisions and applies no schema changes itself,
leaving one head. The notification and exposure-surface CHECKs already
stand at the fork/upstream union after `0414` runs, so nothing here
rewrites them.

Revision ID: 0415_merge_t3_v11110
Revises: 0412_merge_t3_v11080, 0414_merge_t3_v11100
Create Date: 2026-12-07
"""

revision: str = "0415_merge_t3_v11110"
down_revision: tuple[str, str] = (
    "0412_merge_t3_v11080",
    "0414_merge_t3_v11100",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
