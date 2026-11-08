-- 081 Per-country rollup for the role-family pyramid (#365).
--
-- fetchPyramidRows (lib/betty/dashboard-queries.ts) read the live view
-- canonical_role_family_comparison (015; supply side redefined by 076). The
-- view FULL JOINs internal supply to external demand on
-- `country_code is not distinct from`, so `where country_code = $1` cannot
-- reach people_current or job_postings: every call aggregated every
-- country's people and postings and then kept one country.
--
-- Fix: dashboard_role_family_comparison_rollup holds the view's rows as they
-- are (every country, MY and null-country rows included, so the reader's
-- filters and sums are unchanged). refresh_dashboard_role_family_comparison_
-- rollup() rebuilds it with DELETE, not TRUNCATE, so readers are never
-- blocked (same as 061/074). refresh_dashboard_analytics_rollups() calls it,
-- so refresh_dashboard_rollups() and every load hook that runs it keep the
-- rollup current. fetchPyramidRows reads the rollup and falls back to the
-- live view when the table is missing or holds no rows for the scope.
--
-- role_family_mapping_snapshot (the prior-week comparison) is still read
-- live by the dashboard; this rollup does not touch it.
--
-- refresh_dashboard_analytics_rollups() below is 077's definition plus the
-- new call at the end. Any future migration that redefines it must keep
-- calling refresh_dashboard_role_family_comparison_rollup(). A migration
-- that changes role_family_aliases, external_posting_role_family_mappings or
-- the comparison views must call it too.

create table if not exists betty_workforce.dashboard_role_family_comparison_rollup (
  country_code char(2),
  canonical_role_family_key text not null,
  canonical_role_family_name text,
  internal_supply integer not null,
  external_demand integer not null,
  unmapped_people_count integer not null,
  unmapped_posting_count integer not null,
  refreshed_at timestamptz not null default now()
);

-- No index: the table holds one row per country and role family (54 rows,
-- one page, on the 2026-09-27 prod copy), and the reader compares
-- country_code as text, which a char(2) index could not serve anyway.

comment on table betty_workforce.dashboard_role_family_comparison_rollup is
  'Rows of canonical_role_family_comparison, rebuilt by refresh_dashboard_role_family_comparison_rollup() (081). Read by fetchPyramidRows.';

create or replace function betty_workforce.refresh_dashboard_role_family_comparison_rollup()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_role_family_comparison_rollup;

  insert into betty_workforce.dashboard_role_family_comparison_rollup (
    country_code,
    canonical_role_family_key,
    canonical_role_family_name,
    internal_supply,
    external_demand,
    unmapped_people_count,
    unmapped_posting_count,
    refreshed_at
  )
  select
    c.country_code,
    c.canonical_role_family_key,
    c.canonical_role_family_name,
    c.internal_supply,
    c.external_demand,
    c.unmapped_people_count,
    c.unmapped_posting_count,
    refreshed_at_value
  from betty_workforce.canonical_role_family_comparison c;
end;
$$;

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

select betty_workforce.refresh_dashboard_role_family_comparison_rollup();
