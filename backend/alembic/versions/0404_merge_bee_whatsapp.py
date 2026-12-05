"""Join the BEE staging and upstream WhatsApp migration histories."""

from collections.abc import Sequence

revision: str = "0404_merge_bee_whatsapp"
down_revision: tuple[str, str] = (
    "0326_bee_stage_batches",
    "0403_whatsapp_personal_exposure",
)
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
