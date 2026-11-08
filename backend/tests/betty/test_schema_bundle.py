"""Static checks on the Betty schema bundle (no database needed)."""

import re

from app.betty.schema.loader import BETTY_SCHEMAS, SQL_DIR, manifest_files

BUNDLE = (SQL_DIR / "dashboard_schema.sql").read_text()


def test_manifest_lists_every_sql_file_once() -> None:
    listed = manifest_files()
    assert len(listed) == len(set(listed))
    assert set(listed) == {p.name for p in SQL_DIR.glob("*.sql")}


def test_every_schema_the_bundle_creates_is_dropped_on_downgrade() -> None:
    created = set(re.findall(r"^CREATE SCHEMA (\w+);", BUNDLE, re.M))
    assert created and created <= set(BETTY_SCHEMAS)


def test_bundle_has_no_session_state_or_psql_commands() -> None:
    # A `SET search_path` or `\restrict` line would leak into the migration session.
    assert not re.search(r"^(\\|SET |SELECT pg_catalog\.set_config)", BUNDLE, re.M)


def test_bundle_has_dashboard_tables_and_no_excluded_domains() -> None:
    tables = set(re.findall(r"^CREATE TABLE betty_workforce\.(\w+)", BUNDLE, re.M))
    assert {"people", "dashboard_profiles", "dashboard_workforce_scope_rollup"} <= tables
    assert not any(t.startswith(("auth_", "chat_", "kb_", "agent_run", "mi_")) for t in tables)
    assert "CREATE EXTENSION" not in BUNDLE
