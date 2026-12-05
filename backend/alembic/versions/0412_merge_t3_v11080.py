"""Join Betty's BEE stage-batches branch with the upstream 1.108.0 head.

Betty's ``0326_bee_stage_batches`` chains after ``0325_merge_t3_rooms_v173``,
the same parent upstream's ``0326_provider_account_pools`` used; upstream
joined its side at ``0331_merge_t3_rooms_and_v1761`` and the chain now ends
at ``0411_merge_t3_v11080``. This merge preserves both parent revisions and
applies no schema changes itself, leaving one head.
"""

revision: str = "0412_merge_t3_v11080"
down_revision: tuple[str, str] = (
    "0326_bee_stage_batches",
    "0411_merge_t3_v11080",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
