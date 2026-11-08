"""Betty workforce schema (betty_workforce, betty_ingestion, betty_legacy, bee_raw, ...).

Creates every table, view, function, trigger and rollup that betty-next owns, with
the same schema and table names, so betty-next queries port verbatim. Needs the
`vector` and `pgcrypto` extensions (the pgvector image has both).

Downgrade drops the Betty schemas. Nothing else writes to them.
"""

from app.betty.schema.loader import apply_schema, drop_schemas
from alembic import op

revision: str = "0296_betty_workforce_schema"
down_revision: str = "0295_tool_approval_consent"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    # 112 builds an index CONCURRENTLY, which cannot run inside the migration transaction.
    apply_schema(op.get_bind(), op.get_context().autocommit_block)


def downgrade() -> None:
    drop_schemas(op.get_bind())
