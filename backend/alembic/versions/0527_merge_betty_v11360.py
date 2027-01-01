"""Join the Betty head with the upstream 1.136.0 migration chain.

Betty's head `0523_merge_betty_v11350` joins
`0520_merge_betty_overview` with `0522_merge_t3_v11350`, while
upstream 1.136.0 added `0522_model_member_assertion`,
`0523_workflow_agent_stop` and `0524_own_account_approvals` on top
of `0521_zalo_channel` (upstream numbering collides with fork
numbering and is never renumbered). Shared Memory Phase 0 and
Phase 1 are T3OS fork features Betty never carried, so their
merges are reverted in this sync and the t3 merge revisions
`0525_merge_t3_v11360` and `0526_merge_shared_memory_phase1` that
joined them are dropped; no shared-memory tables arrive. This
merge revision only re-joins the two heads into one; it carries no
operations of its own. Note the upstream
`0524_own_account_approvals` downgrade drops the own-account
approval columns, and on this fork `members_approve_own_accounts`
defaults off so decide authority stays privileged or own-run until
an organization opts in.

Revision ID: 0527_merge_betty_v11360
Revises: 0523_merge_betty_v11350, 0524_own_account_approvals
Create Date: 2027-01-01
"""

revision: str = "0527_merge_betty_v11360"
down_revision: tuple[str, str] = (
    "0523_merge_betty_v11350",
    "0524_own_account_approvals",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
