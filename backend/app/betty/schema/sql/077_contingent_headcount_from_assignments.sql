-- 077 Contingent headcount from contingent assignments.
--
-- dashboard_worker_type_rollup (073) counted contingent workers from
-- people_current, i.e. the contingent rows of the latest roster file. The
-- September roster lists 114 SG contingent workers, but the September
-- contingent assignments extract lists 737 active ones (TH 207 vs 25, ID 112
-- vs 17 on 2026-10-01). The assignment loader matched most of them by
-- enterprise id to people rows from the May contingent file, which
-- people_current excludes, so the M2 workforce split showed SG contingent at
-- 3.5% while the M2 contractor capacity panel, which reads the assignments,
-- showed 744.
--
-- Fix: refresh_dashboard_worker_type_rollup() keeps employees (and any other
-- roster worker type) from people_current, and counts contingent workers as
-- distinct people with an Active assignment in each country's latest
-- assignment snapshot whose end date has not passed. Unmatched assignments
-- count once each by assignment id. refresh_dashboard_analytics_rollups()
-- calls it after _scoped_base(), whose roster-only insert it replaces, in the
-- same transaction. Any future migration that redefines
-- refresh_dashboard_analytics_rollups() must keep calling it.
--
-- The sector-filtered path (fetchWorkerTypeRows with a sector) still reads
-- people_current: assignments carry a service group, not a client sector.

create or replace function betty_workforce.refresh_dashboard_worker_type_rollup()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_worker_type_rollup;

  insert into betty_workforce.dashboard_worker_type_rollup (
    country_code,
    worker_type,
    headcount,
    rent_signal_count,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  latest_assignments as (
    select country_code, max(snapshot_date) as snapshot_date
    from betty_workforce.contingent_assignments
    where status = 'Active'
    group by 1
  ),
  workers as materialized (
    select country_code, worker_type, person_id::text as worker_key
    from betty_workforce.people_current
    where country_code in ('SG', 'TH', 'MY', 'ID')
      and worker_type <> 'contingent'
    union all
    select ca.country_code,
           'contingent',
           coalesce(ca.person_id::text, 'assignment:' || ca.assignment_id)
    from betty_workforce.contingent_assignments ca
    join latest_assignments l
      on l.country_code = ca.country_code
     and l.snapshot_date = ca.snapshot_date
    where ca.country_code in ('SG', 'TH', 'MY', 'ID')
      and ca.status = 'Active'
      and (ca.current_end_date is null or ca.current_end_date >= ca.snapshot_date)
  )
  select s.country_code,
         w.worker_type,
         count(distinct w.worker_key)::int,
         count(distinct w.worker_key) filter (where w.worker_type = 'contingent')::int,
         refreshed_at_value
  from scopes s
  join workers w
    on s.country_code is null or w.country_code = s.country_code
  group by 1, 2;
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
end;
$$;

select betty_workforce.refresh_dashboard_worker_type_rollup();
