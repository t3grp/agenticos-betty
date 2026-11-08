-- 073 Current-roster worker-type and workforce-scope rollups.
--
-- 1. dashboard_worker_type_rollup (all-sector worker mix) read
--    scoped_workforce_people, a view over the raw people table, so it counted
--    every loaded snapshot's leavers: SG showed 2,990 employees + 2,820
--    contingent against a current roster of 3,184 + 114 on 2026-10-01. The
--    sector-filtered query (fetchWorkerTypeRows) and every other scoped-base
--    rollup already read people_current. Fix: the worker-type insert reads
--    people_current; refresh_dashboard_analytics_rollups_scoped_base() is the
--    live prod definition (pg_get_functiondef, = 061) with only that CTE changed.
--
-- 2. dashboard_workforce_scope_rollup was only ever filled by
--    refresh_dashboard_serving_rollups(), which nothing calls after 007: the
--    workforce loaders (scripts/ops/load-sea-*) and roster migrations call
--    refresh_dashboard_analytics_rollups(). Prod still held the 2026-06-16
--    snapshot (SG source headcount 7,927, raw people incl. leavers and
--    contingent). Fix: a dedicated refresh_dashboard_workforce_scope_rollup()
--    over current employees, called by refresh_dashboard_analytics_rollups()
--    (the path workforce loads already take) and by
--    refresh_dashboard_serving_rollups(), which keeps its market rollups
--    (live definition minus the inline scope insert).
--
-- Both rollups are refreshed at the end.

create or replace function betty_workforce.refresh_dashboard_workforce_scope_rollup()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_workforce_scope_rollup;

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
  -- Current employees (people_current, the population every other workforce
  -- rollup and the sector-filtered scope query count), split by the country
  -- scope rule that scoped_workforce_people evaluates.
  select
    p.country_code,
    coalesce(swp.country_name, p.country_code::text, 'Other / unmapped'),
    coalesce(swp.default_scope_mode, 'unmapped'),
    coalesce(swp.scope_basis, 'No country scope rule configured'),
    count(*)::int,
    count(*) filter (where swp.in_default_country_scope)::int,
    count(*) filter (where not coalesce(swp.in_default_country_scope, false))::int,
    refreshed_at_value
  from betty_workforce.people_current p
  join betty_workforce.scoped_workforce_people swp using (person_id)
  where p.worker_type = 'employee'
    and p.country_code in ('SG', 'ID', 'TH', 'MY')
  group by 1, 2, 3, 4;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_analytics_rollups_scoped_base()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_country_count_rollup;
  delete from betty_workforce.dashboard_service_line_mix_rollup;
  delete from betty_workforce.dashboard_worker_type_rollup;
  delete from betty_workforce.dashboard_industry_cluster_rollup;
  delete from betty_workforce.dashboard_industry_heatmap_column_rollup;
  delete from betty_workforce.dashboard_industry_heatmap_count_rollup;
  delete from betty_workforce.dashboard_demographic_mix_rollup;
  delete from betty_workforce.dashboard_skills_readiness_rollup;
  delete from betty_workforce.dashboard_learning_capability_rollup;


  insert into betty_workforce.dashboard_country_count_rollup (
    country_code,
    country,
    headcount,
    share,
    status,
    sort_order,
    refreshed_at
  )
  with counts as (
    select coalesce(country_code, 'NA') as country_code, count(*)::int as headcount
    from betty_workforce.people_current
    where worker_type = 'employee'
      and country_code in ('SG', 'TH', 'MY', 'ID')
    group by 1
  ),
  total as (
    select greatest(sum(headcount), 1)::numeric as total from counts
  )
  select country_code,
         case country_code when 'SG' then 'Singapore' when 'TH' then 'Thailand' when 'MY' then 'Malaysia' when 'ID' then 'Indonesia' else 'Other / unmapped' end,
         headcount,
         round((headcount::numeric / total.total) * 100)::int,
         case country_code when 'SG' then 'Live' when 'TH' then 'Active' when 'MY' then 'Regional baseline' when 'ID' then 'Regional baseline' else 'Mapped' end,
         case country_code when 'SG' then 1 when 'TH' then 2 when 'MY' then 3 when 'ID' then 4 else 5 end,
         refreshed_at_value
  from counts cross join total
  order by 6, headcount desc
  limit 6;

  insert into betty_workforce.dashboard_service_line_mix_rollup (
    country_code,
    service_line,
    headcount,
    share,
    rank_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  service_lines as (
    select s.country_code,
           coalesce(nullif(btrim(p.source_row_payload->>'Cost Center Level 2'), ''), 'Unmapped') as service_line,
           count(*)::int as headcount
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    group by 1, 2
  ),
  ranked as (
    select *,
           row_number() over (partition by country_code order by headcount desc, service_line) as rank_order,
           round((headcount::numeric / greatest(sum(headcount) over (partition by country_code), 1)) * 100)::int as share
    from service_lines
  )
  select country_code, service_line, headcount, share, rank_order, refreshed_at_value
  from ranked
  where rank_order <= 5;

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
  -- Current roster only (073): scoped_workforce_people reads the raw people
  -- table, which keeps every loaded snapshot's leavers.
  scoped_people as materialized (
    select
      country_code,
      worker_type
    from betty_workforce.people_current
    where country_code in ('SG', 'TH', 'MY', 'ID')
  )
  select s.country_code,
         p.worker_type,
         count(*)::int,
         count(*) filter (where p.worker_type = 'contingent')::int,
         refreshed_at_value
  from scopes s
  join scoped_people p
    on s.country_code is null or p.country_code = s.country_code
  group by 1, 2;

  insert into betty_workforce.dashboard_industry_cluster_rollup (
    country_code,
    leadership_cluster,
    raw_industry_level_1,
    raw_industry,
    headcount,
    requires_human_review,
    source_trace,
    rank_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  base as materialized (
    select s.country_code,
           coalesce(nullif(btrim(p.source_row_payload->>'Industry Level 1'), ''), 'Not provided') as raw_industry_level_1,
           coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided') as raw_industry
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
  ),
  grouped as (
    select country_code, raw_industry_level_1, raw_industry, count(*)::int as headcount
    from base
    group by 1, 2, 3
  ),
  mapped as (
    select country_code,
           raw_industry_level_1,
           raw_industry,
           headcount,
           case
             when lower(raw_industry_level_1 || ' ' || raw_industry) ~ 'health|public' then 'HMPS'
             when lower(raw_industry_level_1 || ' ' || raw_industry) ~ 'financial|bank|insurance|capital market|glc' then 'BIG'
             when lower(raw_industry_level_1 || ' ' || raw_industry) ~ 'communications|products|resources|consumer|industrial|retail|travel|technology' then 'MNC'
             else 'Unmapped'
           end as leadership_cluster
    from grouped
  ),
  ranked as (
    select *,
           row_number() over (partition by country_code order by headcount desc, leadership_cluster, raw_industry_level_1, raw_industry) as rank_order
    from mapped
  )
  select country_code,
         leadership_cluster,
         raw_industry_level_1,
         raw_industry,
         headcount,
         leadership_cluster = 'Unmapped',
         'people.source_row_payload.Industry Level 1 / Industry',
         rank_order,
         refreshed_at_value
  from ranked
  where rank_order <= 10;

  insert into betty_workforce.dashboard_industry_heatmap_column_rollup (
    country_code,
    raw_label,
    label,
    headcount,
    rank_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  raw_industries as materialized (
    select s.country_code,
           coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided') as raw_label,
           count(*)::int as headcount
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    group by 1, 2
  ),
  ranked as (
    select *,
           regexp_replace(raw_label, ' Aligned$', '') as label,
           row_number() over (partition by country_code order by headcount desc, raw_label) as rank_order
    from raw_industries
    where raw_label <> 'Not provided'
  )
  select country_code, raw_label, label, headcount, rank_order, refreshed_at_value
  from ranked
  where rank_order <= 7;

  insert into betty_workforce.dashboard_industry_heatmap_count_rollup (
    country_code,
    level_label,
    industry,
    count,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  base as materialized (
    select s.country_code,
           lower(coalesce(p.management_level, p.career_level, '')) as level_text,
           coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided') as industry
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
  ),
  levelled as (
    select country_code,
           case
             when level_text ~ 'managing director|smd|associate director|^[1-5](-|$)' then 'MD / Director'
             when level_text ~ 'senior manager|^6(-|$)' then 'Senior Mgr'
             when level_text ~ 'manager|associate manager|^7(-|$)|^8(-|$)' then 'Manager'
             when level_text ~ 'consultant|team lead|^9(-|$)' then 'Consultant'
             when level_text ~ 'analyst|associate|^10(-|$)|^11(-|$)|^12(-|$)|^13(-|$)' then 'Analyst'
             else 'Unclassified'
           end as level_label,
           industry
    from base
  )
  select country_code, level_label, industry, count(*)::int, refreshed_at_value
  from levelled
  group by 1, 2, 3;

  insert into betty_workforce.dashboard_demographic_mix_rollup (
    country_code,
    mix_type,
    label,
    count,
    percent,
    sort_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  tenure as (
    select s.country_code,
           'tenure' as mix_type,
           case
             when p.hire_date is null then 'Not provided'
             when age(current_date, p.hire_date) < interval '2 years' then '< 2 years'
             when age(current_date, p.hire_date) < interval '5 years' then '2-5 years'
             when age(current_date, p.hire_date) < interval '10 years' then '5-10 years'
             else '10+ years'
           end as label,
           case
             when p.hire_date is null then 5
             when age(current_date, p.hire_date) < interval '2 years' then 1
             when age(current_date, p.hire_date) < interval '5 years' then 2
             when age(current_date, p.hire_date) < interval '10 years' then 3
             else 4
           end as sort_order,
           count(*)::int as count
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.source_files sf
      on sf.source_file_id = p.source_file_id
     and sf.source_family = 'employee_headcount'
    group by 1, 2, 3, 4
  ),
  employee_type as (
    select s.country_code,
           'employee_type' as mix_type,
           coalesce(nullif(btrim(p.source_row_payload->>'Employee Type'), ''), p.worker_type, 'Not provided') as label,
           row_number() over (partition by s.country_code order by count(*) desc, coalesce(nullif(btrim(p.source_row_payload->>'Employee Type'), ''), p.worker_type, 'Not provided'))::int as sort_order,
           count(*)::int as count
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type in ('employee', 'contingent')
     and (s.country_code is null or p.country_code = s.country_code)
    group by 1, 2, 3
  ),
  industry as (
    select s.country_code,
           'industry' as mix_type,
           coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided') as label,
           row_number() over (partition by s.country_code order by count(*) desc, coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided'))::int as sort_order,
           count(*)::int as count
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    group by 1, 2, 3
  ),
  learning as (
    select s.country_code,
           'learning' as mix_type,
           cap.radar_domain as label,
           row_number() over (partition by s.country_code order by count(*) desc, cap.radar_domain)::int as sort_order,
           count(*)::int as count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join lateral (
      select m.capability_id
      from betty_workforce.course_capability_mappings m
      where m.course_id = le.course_id
      order by
        m.primary_mapping desc,
        (m.review_status = 'approved') desc,
        case m.mapping_confidence
          when 'high' then 1
          when 'medium' then 2
          else 3
        end,
        m.created_at
      limit 1
    ) mapping on true
    join betty_workforce.capabilities cap using (capability_id)
    left join betty_workforce.people p using (person_id)
    where (
        p.person_id is null
        or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
      )
      and cap.radar_domain <> 'Unknown / needs review'
    group by 1, 2, 3
  ),
  unioned as (
    select * from tenure
    union all select * from employee_type where sort_order <= 6
    union all select * from industry where sort_order <= 8
    union all select * from learning where sort_order <= 8
  )
  select country_code,
         mix_type,
         label,
         count,
         round((count::numeric / greatest(sum(count) over (partition by country_code, mix_type), 1)) * 100)::int,
         sort_order,
         refreshed_at_value
  from unioned;

  -- (035's readiness_scope-filtered skills insert removed: it always returned
  -- 0 rows in ~22s and refresh_dashboard_skills_readiness_rollup() rebuilds
  -- that table right after.)
  insert into betty_workforce.dashboard_learning_capability_rollup (
    country_code,
    capability_category,
    capability_confidence,
    capability_rationale,
    capability_review_status,
    enrolment_count,
    rank_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  grouped as (
    select s.country_code,
           c.capability_category,
           c.capability_confidence,
           c.capability_rationale,
           c.capability_review_status,
           count(*)::int as enrolment_count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join betty_workforce.courses c using (course_id)
    left join betty_workforce.people p using (person_id)
    where p.person_id is null
       or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
    group by 1, 2, 3, 4, 5
  ),
  ranked as (
    select *,
           row_number() over (partition by country_code order by enrolment_count desc, capability_category) as rank_order
    from grouped
  )
  select country_code, capability_category, capability_confidence, capability_rationale, capability_review_status, enrolment_count, rank_order, refreshed_at_value
  from ranked
  where rank_order <= 10;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_serving_rollups()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();

  truncate table
    betty_workforce.dashboard_market_source_rollup,
    betty_workforce.dashboard_market_sector_job_trends,
    betty_workforce.dashboard_job_title_mapping_rollup;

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

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_scoped_base();
  perform betty_workforce.refresh_dashboard_skills_readiness_rollup();
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();
end;
$$;

select betty_workforce.refresh_dashboard_analytics_rollups();
