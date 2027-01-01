"""Join the Betty head with the upstream 1.138.0 migration chain.

Betty's head `0527_merge_betty_v11360` joins
`0523_merge_betty_v11350` with upstream
`0524_own_account_approvals`, while upstream 1.137.0/1.138.0 added
`0525_workflow_started_by_person` and
`0526_watch_check_found_nothing` on top of
`0524_own_account_approvals` (upstream numbering collides with fork
numbering and is never renumbered). Shared Memory Phase 0 and
Phase 1 are T3OS fork features Betty never carried, so the t3 merge
revision `0527_merge_t3_v11380` that joined the Shared Memory chain
is dropped in this sync; no shared-memory tables arrive. This merge
revision only re-joins the two heads into one; it carries no
operations of its own.

Revision ID: 0528_merge_betty_v11380
Revises: 0527_merge_betty_v11360, 0526_watch_check_found_nothing
Create Date: 2027-01-02
"""

revision: str = "0528_merge_betty_v11380"
down_revision: tuple[str, str] = (
    "0527_merge_betty_v11360",
    "0526_watch_check_found_nothing",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
