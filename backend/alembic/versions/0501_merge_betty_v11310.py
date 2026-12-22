"""Join Betty's applied migration head with T3 v1.131.0.

Betty's head `0500_betty_phase3_hardening` is the deployed 1.129.0
chain plus the Phase 3 artifact hardening; the t3 head
`0500_merge_t3_v11310` carries upstream 1.130.0 and 1.131.0
(collaborative Apps, artifact workspace and files). This revision
only joins the two histories; it carries no operations of its own.
The grant-touching revision in the t3 chain,
`0492_artifact_workspace`, is additive: it adds the nullable
`resource_grants.discussion` column and its check constraint, and
deletes or rewrites no existing grant rows, so fork rows survive
the upgrade as they are. Fresh grant counting and a verified backup
remain deploy-stage gates, as usual.

Revision ID: 0501_merge_betty_v11310
Revises: 0500_betty_phase3_hardening, 0500_merge_t3_v11310
"""

revision: str = "0501_merge_betty_v11310"
down_revision: tuple[str, str] = (
    "0500_betty_phase3_hardening",
    "0500_merge_t3_v11310",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
