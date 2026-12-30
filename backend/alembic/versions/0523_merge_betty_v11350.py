"""Join the Betty head with the t3 1.135.0 migration chain.

Betty's head ``0520_merge_betty_overview`` joins
``0519_merge_betty_v11340`` with ``0519_merge_overview``, while t3's
head ``0522_merge_t3_v11350`` joins ``0519_merge_overview`` with the
upstream 1.135.0 chain ending at ``0521_zalo_channel`` (upstream
``0518``-``0521`` collide with fork numbering and are never
renumbered). This merge revision only re-joins the two heads into
one; it carries no operations of its own. Note the upstream steps
are not all freely reversible: the ``0520_speech_service_connections``
downgrade stops while a ``speech`` connection exists or an
organization transcribes on one, and the ``0521_zalo_channel``
downgrade deletes Zalo bots and their bindings.

Revision ID: 0523_merge_betty_v11350
Revises: 0520_merge_betty_overview, 0522_merge_t3_v11350
Create Date: 2026-12-31
"""

revision: str = "0523_merge_betty_v11350"
down_revision: tuple[str, str] = (
    "0520_merge_betty_overview",
    "0522_merge_t3_v11350",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
