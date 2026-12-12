"""Join Betty's applied migration head with upstream T3 v1.120.0.

Upstream edited already-applied revisions 0401, 0412, and 0414. Restore the
combined CHECK values here for databases already at `0415_merge_t3_v11110`.
The surface and notification values are string checks, not PostgreSQL enum
types. Dropping before recreating each constraint makes this repair repeatable.
"""

from alembic import op

revision: str = "0436_merge_t3_v11200"
down_revision: tuple[str, str] = (
    "0415_merge_t3_v11110",
    "0435_react_artifact_versions",
)
branch_labels: None = None
depends_on: None = None

_SURFACE_CHECK = "agent_exposures_ck_exposure_surface_check"
_EVENT_CHECKS = (
    ("notifications", "ck_notifications_event_type"),
    ("notification_preferences", "ck_notification_preferences_event_type"),
)
_EVENT_TYPES = (
    "'budget_exceeded', 'approval_requested', 'approval_expired', 'run_completed', 'run_failed', "
    "'ingestion_completed', 'ingestion_failed', 'usage_report', 'agent_usage_report', "
    "'security_event', 'configuration_changed', 'announcement', 'artifact_version_published', "
    "'resource_shared', 'budget_warning', 'mcp_server_down', 'mcp_server_recovered', "
    "'background_task_paused', 'eval_suite_failed', 'promotion_overridden', "
    "'shared_change_applied', 'workflow_notification', 'artifact_owner_changed', "
    "'artifact_share_requested', 'capability_requested', 'suggestion', 'finding', "
    "'improvement_finished', 'eval_suite_reevaluated', 'eval_run_finished', "
    "'case_generation_finished', 'workflow_log_alert', 'room_mention', 'room_thread_reply', "
    "'invitation_received', 'mentioned', 'channel_binding_requested', 'channel_binding_decided', "
    "'content_reported', 'workflow_input_requested'"
)
_SURFACES = (
    "'slack', 'telegram', 'mattermost', 'teams', 'discord', 'sms', 'email', 'imessage', 'matrix', "
    "'whatsapp_personal', 'google_chat', 'whatsapp'"
)


def _replace_check(table: str, name: str, expression: str) -> None:
    op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")
    op.create_check_constraint(op.f(name), table, expression)


def upgrade() -> None:
    _replace_check("agent_exposures", _SURFACE_CHECK, f"surface IN ({_SURFACES})")
    for table, name in _EVENT_CHECKS:
        _replace_check(table, name, f"event_type IN ({_EVENT_TYPES})")


def downgrade() -> None:
    # Keep the union: both parent histories remain valid after this merge.
    pass
