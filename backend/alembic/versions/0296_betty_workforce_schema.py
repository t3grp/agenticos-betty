"""Betty dashboard schema (betty_workforce).

Creates the tables, views, rollups and functions betty-next's /api/dashboard/*
routes read, with the same names, so its queries port verbatim. The list and how
it was traced: docs/betty/schema-migration.md.

Downgrade drops the schema. Nothing else writes to it.
"""

from app.betty.schema.loader import apply_schema, drop_schemas
from alembic import op

revision: str = "0296_betty_workforce_schema"
down_revision: str = "0295_tool_approval_consent"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    apply_schema(op.get_bind())


def downgrade() -> None:
    drop_schemas(op.get_bind())
