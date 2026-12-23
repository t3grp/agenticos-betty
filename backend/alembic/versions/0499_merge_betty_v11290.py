"""Join Betty's applied migration head with T3 v1.129.0.

Betty's head `0494_betty_phase3_artifacts` is the deployed 1.127.0
chain; the t3 head `0498_merge_t3_v11290` carries upstream 1.128.0
and 1.129.0 (custom roles, per-resource create permissions,
`api_keys:view`/`api_keys:revoke`, departed-member grant cleanup).
This revision only joins the two histories; it carries no operations
of its own. None of the 1.128.0/1.129.0 revisions rewrites an
existing CHECK constraint: `0494_create_permissions` only backfills
stored credential scopes and `0495_custom_roles` only adds new
tables, columns and CHECKs, so fork rows survive the upgrade as they
are. Note `0492_drop_departed_member_grants` deletes grants held by
people who are no longer members of the grant's organization (group
grants untouched) and its downgrade does not restore them.

Revision ID: 0499_merge_betty_v11290
Revises: 0494_betty_phase3_artifacts, 0498_merge_t3_v11290
"""

revision: str = "0499_merge_betty_v11290"
down_revision: tuple[str, str] = (
    "0494_betty_phase3_artifacts",
    "0498_merge_t3_v11290",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
