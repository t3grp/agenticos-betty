# Betty schema in BettyOS

Alembic revision `0296_betty_workforce_schema` creates betty-next's database objects with identical
schema and table names. SQL is verbatim in `backend/app/betty/schema/sql/` (betty-next `db/migrations`
plus root `db/migrations`, merged by number then name, `R__` files last; `031_state_version.sql` is
skipped, as betty-next's runner skips it). Order: `manifest.txt`.

Needs `vector` and `pgcrypto` (the pgvector image has both). Downgrade drops the seven Betty schemas.

## Updating from betty-next

Copy the new file into `sql/`, append it to `manifest.txt`, and add a new revision that applies only that file.
Do not edit `0296` once it has run anywhere.

## Proof (scratch Postgres 16)

222 base tables + 22 views in 7 schemas (218 `betty_workforce`, 12 `betty_ingestion`, 4 `betty_external`,
3 `betty_governance`, 3 `betty_kg`, 2 `betty_legacy`, 2 `bee_raw`). 226 distinct `CREATE TABLE` names in the
source, 4 dropped again by later migrations, 0 missing after upgrade. `downgrade base` leaves 0 Betty tables;
a second `upgrade head` gives an identical table list.

## Tables NOT to copy from production

Created here so queries and code work, but load no rows:

- Auth and sessions: `auth_email_codes`, `auth_invites`, `auth_sessions`, `auth_user_grants`, `rate_limit_window`
- Chat, runs, rooms: `chat_sessions`, `chat_messages`, `ask_betty_feedback`, `ask_betty_write_approvals`,
  `agent_runs`, `agent_run_events`, `agent_run_artifacts`, `agent_run_artifact_blobs`, `betty_rooms`,
  `betty_room_messages`, `betty_room_runs`, `saved_artifacts`, `saved_artifact_shares`
- Audit and queues: `rbac_audit_events`, `audit_event_search`, `planning_audit_events`, `planning_action_outbox`,
  `production_load_audit`, `kg_refresh_audit`, `mi_audit`
- Do not create or copy `betty_workforce.schema_migrations` (betty-next's own ledger; Alembic replaces it).
- Hold until entitlements are mapped to BettyOS orgs: `rbac_scope_grants`.
