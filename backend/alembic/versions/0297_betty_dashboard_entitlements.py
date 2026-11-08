"""Betty dashboard entitlements and RBAC audit tables.

Adds `betty_workforce.dashboard_entitlements` and `betty_workforce.rbac_audit_events`
(app/betty/dashboard/entitlements_schema.sql), which the dashboard API reads and writes.
Downgrade drops only these two tables; the 0296 schema stays.
"""

from app.betty.dashboard.access import apply_entitlements_schema, drop_entitlements_schema
from alembic import op

revision: str = "0297_betty_dashboard_entitlements"
down_revision: str = "0296_betty_workforce_schema"
branch_labels: None = None
depends_on: None = None


def upgrade() -> None:
    apply_entitlements_schema(op.get_bind())


def downgrade() -> None:
    drop_entitlements_schema(op.get_bind())
