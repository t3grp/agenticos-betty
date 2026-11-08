-- Issue #367: drop the two GIN indexes on rbac_audit_events.
--
-- Created in db/migrations/013_audit_logging_model.sql (repo root). No query
-- filters on entitlement_context or requested_payload_summary with a jsonb
-- operator, and prod pg_stat_user_indexes (checked 2026-10-02, stats never
-- reset, ~10k rows) showed idx_scan = 0 for both. Every audit insert still
-- paid to maintain them.
--
-- Plain DROP INDEX (not CONCURRENTLY): the migration runner sends each file as
-- one multi-statement query, which runs in an implicit transaction where
-- CONCURRENTLY is not allowed. The table is small (~8 MB) and the runner sets
-- lock_timeout and retries, so the brief ACCESS EXCLUSIVE lock is acceptable.

drop index if exists betty_workforce.rbac_audit_events_entitlement_context_gin_idx;
drop index if exists betty_workforce.rbac_audit_events_request_payload_gin_idx;
