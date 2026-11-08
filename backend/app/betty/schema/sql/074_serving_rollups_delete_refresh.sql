-- 074 Serving rollup refresh without TRUNCATE.
--
-- refresh_dashboard_serving_rollups() (073) clears the market serving rollups
-- with TRUNCATE. TRUNCATE holds ACCESS EXCLUSIVE until commit and blocks every
-- dashboard read for the whole refresh. Now that refresh_dashboard_rollups()
-- (066) runs it after every data load, it uses DELETE instead, as 061 did for
-- the analytics rollups. The body is otherwise 073's definition verbatim.
--
-- This change was first written into 066. It lives here because 066 is applied
-- after 067-073 on databases that already ran them, and redefining the
-- function there would have reverted 073's current-roster workforce scope.

create or replace function betty_workforce.refresh_dashboard_serving_rollups()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();

  delete from betty_workforce.dashboard_market_source_rollup;
  delete from betty_workforce.dashboard_market_sector_job_trends;
  delete from betty_workforce.dashboard_job_title_mapping_rollup;

  insert into betty_workforce.dashboard_market_source_rollup (
    market_source_id,
    source_name,
    source_type,
    source_country,
    posting_snapshot_date,
    extraction_method,
    source_confidence,
    posting_count,
    latest_posted_date,
    refreshed_at
  )
  select
    ms.market_source_id,
    ms.source_name,
    ms.source_type,
    ms.source_country,
    ms.posting_snapshot_date,
    ms.extraction_method,
    ms.source_confidence,
    count(distinct jp.job_posting_id)::int as posting_count,
    max(jp.job_posted_date)::date as latest_posted_date,
    refreshed_at_value
  from betty_workforce.market_sources ms
  left join betty_workforce.job_postings jp using (market_source_id)
  group by
    ms.market_source_id,
    ms.source_name,
    ms.source_type,
    ms.source_country,
    ms.posting_snapshot_date,
    ms.extraction_method,
    ms.source_confidence;

  insert into betty_workforce.dashboard_market_sector_job_trends (
    source_country,
    sector,
    job_title,
    posted_date,
    posting_count,
    job_total,
    job_rank,
    refreshed_at
  )
  with country_base as (
    select
      ms.source_country,
      coalesce(sc.priority_sector, mc.company_sector_tag, 'Other') as sector,
      coalesce(
        nullif(btrim(jp.job_title_normalized), ''),
        nullif(btrim(jp.role_family), ''),
        nullif(btrim(jp.job_title_raw), ''),
        'Unclassified'
      ) as job_title,
      coalesce(jp.job_posted_date, ms.posting_snapshot_date, current_date)::date as posted_date,
      count(distinct jp.job_posting_id)::int as posting_count
    from betty_workforce.job_postings jp
    left join betty_workforce.market_sources ms using (market_source_id)
    left join betty_workforce.market_companies mc using (market_company_id)
    left join betty_workforce.sector_classifications sc
      on sc.job_posting_id = jp.job_posting_id
    where coalesce(sc.priority_sector, mc.company_sector_tag, 'Other') in (
      'Banking-Insurance-GLC',
      'Health & Public Service',
      'MNC Clients'
    )
      and coalesce(jp.job_posted_date, ms.posting_snapshot_date, current_date) >= current_date - interval '180 days'
    group by 1, 2, 3, 4
  ),
  base as (
    select source_country, sector, job_title, posted_date, posting_count
    from country_base
    union all
    select
      null::char(2) as source_country,
      sector,
      job_title,
      posted_date,
      sum(posting_count)::int as posting_count
    from country_base
    group by sector, job_title, posted_date
  ),
  ranked_jobs as (
    select
      source_country,
      sector,
      job_title,
      sum(posting_count)::int as job_total,
      row_number() over (
        partition by source_country, sector
        order by sum(posting_count) desc, job_title
      )::int as job_rank
    from base
    group by source_country, sector, job_title
  )
  select
    b.source_country,
    b.sector,
    b.job_title,
    b.posted_date,
    b.posting_count,
    r.job_total,
    r.job_rank,
    refreshed_at_value
  from base b
  join ranked_jobs r
    on r.source_country is not distinct from b.source_country
   and r.sector = b.sector
   and r.job_title = b.job_title
  where r.job_rank <= 5;

  insert into betty_workforce.dashboard_job_title_mapping_rollup (
    job_title_raw,
    job_title_normalized,
    posting_count,
    latest_posted_date,
    refreshed_at
  )
  select
    job_title_raw,
    coalesce(job_title_normalized, '') as job_title_normalized,
    count(*)::int as posting_count,
    max(job_posted_date)::date as latest_posted_date,
    refreshed_at_value
  from betty_workforce.job_postings
  group by job_title_raw, coalesce(job_title_normalized, '');
end;
$$;

select betty_workforce.refresh_dashboard_serving_rollups();
