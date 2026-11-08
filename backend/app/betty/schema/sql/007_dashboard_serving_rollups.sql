create table if not exists betty_workforce.dashboard_workforce_scope_rollup (
  country_code char(2) primary key,
  country text not null,
  default_scope_mode text not null,
  scope_basis text not null,
  source_headcount integer not null,
  scoped_headcount integer not null,
  excluded_headcount integer not null,
  refreshed_at timestamptz not null default now()
);

create table if not exists betty_workforce.dashboard_market_source_rollup (
  market_source_id uuid primary key,
  source_name text not null,
  source_type text not null,
  source_country char(2),
  posting_snapshot_date date,
  extraction_method text not null,
  source_confidence numeric(5,4) not null,
  posting_count integer not null,
  latest_posted_date date,
  refreshed_at timestamptz not null default now()
);

create index if not exists dashboard_market_source_rollup_country_snapshot_idx
  on betty_workforce.dashboard_market_source_rollup (
    source_country,
    posting_snapshot_date desc nulls last,
    latest_posted_date desc nulls last
  );

create table if not exists betty_workforce.dashboard_market_sector_job_trends (
  source_country char(2),
  sector text not null,
  job_title text not null,
  posted_date date not null,
  posting_count integer not null,
  job_total integer not null,
  job_rank integer not null,
  refreshed_at timestamptz not null default now()
);

create index if not exists dashboard_market_sector_job_trends_lookup_idx
  on betty_workforce.dashboard_market_sector_job_trends (
    source_country,
    sector,
    job_rank,
    posted_date
  );

create table if not exists betty_workforce.dashboard_job_title_mapping_rollup (
  job_title_raw text not null,
  job_title_normalized text not null,
  posting_count integer not null,
  latest_posted_date date,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_job_title_mapping_rollup_title_uidx
  on betty_workforce.dashboard_job_title_mapping_rollup (
    job_title_raw,
    job_title_normalized
  );

create index if not exists dashboard_job_title_mapping_rollup_order_idx
  on betty_workforce.dashboard_job_title_mapping_rollup (
    posting_count desc,
    latest_posted_date desc nulls last,
    job_title_raw
  );

create or replace function betty_workforce.refresh_dashboard_serving_rollups()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  truncate table
    betty_workforce.dashboard_workforce_scope_rollup,
    betty_workforce.dashboard_market_source_rollup,
    betty_workforce.dashboard_market_sector_job_trends,
    betty_workforce.dashboard_job_title_mapping_rollup;

  insert into betty_workforce.dashboard_workforce_scope_rollup (
    country_code,
    country,
    default_scope_mode,
    scope_basis,
    source_headcount,
    scoped_headcount,
    excluded_headcount,
    refreshed_at
  )
  with scoped_people as (
    select
      p.country_code,
      coalesce(csr.country_name, p.country_code::text, 'Other / unmapped') as country,
      coalesce(csr.default_scope_mode, 'unmapped') as default_scope_mode,
      coalesce(csr.scope_basis, 'No country scope rule configured') as scope_basis,
      case
        when csr.country_code is null then false
        when csr.default_scope_mode = 'country_headcount' then true
        when csr.default_scope_mode = 'supervisory_org_subset'
          and lower(concat_ws(' ',
            ou.org_unit_name,
            ou.hierarchy_path,
            p.market,
            p.source_row_payload->>'Supervisory Organization',
            p.source_row_payload->>'Supervisory Organization Level 1',
            p.source_row_payload->>'Supervisory Organization Level 2',
            p.source_row_payload->>'Supervisory Organization Level 3',
            p.source_row_payload->>'Org Unit Level 1',
            p.source_row_payload->>'Org Unit Level 2',
            p.source_row_payload->>'Org Unit Level 3'
          )) ~ csr.supervisory_org_match_regex then true
        else false
      end as in_default_country_scope
    from betty_workforce.people p
    left join betty_workforce.org_units ou
      on ou.org_unit_id = p.org_unit_id
    left join betty_workforce.country_scope_rules csr
      on csr.country_code = p.country_code
    where p.country_code in ('SG', 'ID', 'TH', 'MY')
  ),
  grouped as (
    select
      country_code,
      country,
      default_scope_mode,
      scope_basis,
      count(*)::int as source_headcount,
      count(*) filter (where in_default_country_scope)::int as scoped_headcount,
      count(*) filter (where not coalesce(in_default_country_scope, false))::int as excluded_headcount
    from scoped_people
    group by country_code, country, default_scope_mode, scope_basis
  )
  select
    country_code,
    country,
    default_scope_mode,
    scope_basis,
    source_headcount,
    scoped_headcount,
    excluded_headcount,
    refreshed_at_value
  from grouped;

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
