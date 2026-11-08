-- 066 Dashboard cold-load performance and rollup freshness.
--
-- 1. Cold dashboard loads returned 503 once the 10s live-route timeout fired.
--    The two learning-completion reads (M3) scanned ~80k heap pages of
--    learning_enrolments per country; a covering partial index turns them into
--    index-only scans (~6x fewer pages).
-- 2. The M2 headcount-derived insights read detoasts every row of the latest
--    headcount workbook (raw_workbook_rows JSONB, ~77MB) per country on each
--    cold load (~2.2s on prod). dashboard_headcount_derived_insight_rollup
--    holds the precomputed rows, keyed by the source file they were built
--    from, so a newer workbook falls back to the live query until the next
--    refresh instead of serving stale numbers. The TypeScript refresh
--    (lib/betty/dashboard-rollup-refresh.ts) fills it; its SQL lives there.
-- 3. The serving rollups from 007 (workforce scope, market sources, market
--    sector job trends, job-title mapping) were only ever refreshed by 007
--    itself, so they stopped at 2026-06-16. refresh_dashboard_rollups() runs
--    both refresh functions and is called after every data load.
--    This migration does NOT redefine refresh_dashboard_serving_rollups():
--    073 owns it (current-roster workforce scope), and 066 is applied after
--    073 on databases that already ran 067-073, so a redefinition here would
--    undo 073 there. The TRUNCATE -> DELETE change is in 074, which runs last
--    everywhere.

create index if not exists learning_enrolments_completion_cover_idx
  on betty_workforce.learning_enrolments (person_id)
  include (completion_date, completion_status, learning_hours)
  where completion_date is not null;

create table if not exists betty_workforce.dashboard_headcount_derived_insight_rollup (
  country_key text not null,
  source_file_id uuid not null,
  section text not null,
  label text not null,
  count integer not null default 0,
  value numeric,
  percent numeric,
  secondary_value numeric,
  secondary_percent numeric,
  detail text not null default '',
  sort_order integer not null default 0,
  row_order integer not null,
  refreshed_at timestamptz not null default now(),
  primary key (country_key, row_order)
);

create or replace function betty_workforce.refresh_dashboard_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups();
  perform betty_workforce.refresh_dashboard_serving_rollups();
end;
$$;

comment on function betty_workforce.refresh_dashboard_rollups() is
  'Refreshes every SQL-built dashboard rollup (analytics + serving). Called after data loads; see migration 066.';

