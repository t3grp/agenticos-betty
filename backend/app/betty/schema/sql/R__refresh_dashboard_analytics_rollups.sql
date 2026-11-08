-- repeatable-since: 116
--
-- The one definition of refresh_dashboard_analytics_rollups(). It runs after
-- every numbered migration and is re-applied whenever this file changes, so a
-- change to what the refresh calls is an edit here, not another copy of the
-- function in a new migration. Migrations numbered above 116 must not define
-- it (tests/db-migrations-registered.test.ts fails if one does).
--
-- This body is 081's, the last numbered definition: each rollup's own
-- refresh function does the work, and this one runs them in order. A new
-- rollup's refresh function is added to the list below. 081 and the earlier
-- numbered definitions stay as history; this file replaces them at the end of
-- every run.

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_scoped_base();
  perform betty_workforce.refresh_dashboard_skills_readiness_rollup();
  perform betty_workforce.refresh_dashboard_learning_capability_rollup();
  perform betty_workforce.refresh_dashboard_worker_type_rollup();
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();
  perform betty_workforce.refresh_dashboard_role_family_comparison_rollup();
end;
$$;
