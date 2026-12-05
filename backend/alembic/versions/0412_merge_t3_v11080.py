"""Join the fork's BEE/WhatsApp head with the upstream 1.108.0 head.

Sherman's `0404_merge_bee_whatsapp` already joins Betty's
`0326_bee_stage_batches` with `0403_whatsapp_personal_exposure`; upstream
ends its side at `0411_merge_t3_v11080`. This merge preserves both parent
revisions and applies no schema changes itself, leaving one head.
"""

revision: str = "0412_merge_t3_v11080"
down_revision: tuple[str, str] = (
    "0404_merge_bee_whatsapp",
    "0411_merge_t3_v11080",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
