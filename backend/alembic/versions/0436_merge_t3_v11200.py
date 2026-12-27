"""Join Betty's applied migration head with upstream T3 v1.120.0.

This revision only joins the two migration histories. The parent revisions
already include their respective schema and constraint changes.
"""

revision: str = "0436_merge_t3_v11200"
down_revision: tuple[str, str] = (
    "0415_merge_t3_v11110",
    "0435_react_artifact_versions",
)
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
