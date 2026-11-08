create table if not exists betty_workforce.dashboard_country_count_rollup (
  country_code text primary key,
  country text not null,
  headcount integer not null,
  share integer not null,
  status text not null,
  sort_order integer not null,
  refreshed_at timestamptz not null default now()
);

create table if not exists betty_workforce.dashboard_service_line_mix_rollup (
  country_code text,
  service_line text not null,
  headcount integer not null,
  share integer not null,
  rank_order integer not null,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_service_line_mix_rollup_scope_uidx
  on betty_workforce.dashboard_service_line_mix_rollup (coalesce(country_code, '__all__'), service_line);

create table if not exists betty_workforce.dashboard_worker_type_rollup (
  country_code text,
  worker_type text not null,
  headcount integer not null,
  rent_signal_count integer not null,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_worker_type_rollup_scope_uidx
  on betty_workforce.dashboard_worker_type_rollup (coalesce(country_code, '__all__'), worker_type);

create table if not exists betty_workforce.dashboard_industry_cluster_rollup (
  country_code text,
  leadership_cluster text not null,
  raw_industry_level_1 text not null,
  raw_industry text not null,
  headcount integer not null,
  requires_human_review boolean not null,
  source_trace text not null,
  rank_order integer not null,
  refreshed_at timestamptz not null default now()
);

create index if not exists dashboard_industry_cluster_rollup_scope_rank_idx
  on betty_workforce.dashboard_industry_cluster_rollup (coalesce(country_code, '__all__'), rank_order);

create table if not exists betty_workforce.dashboard_industry_heatmap_column_rollup (
  country_code text,
  raw_label text not null,
  label text not null,
  headcount integer not null,
  rank_order integer not null,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_industry_heatmap_column_rollup_scope_uidx
  on betty_workforce.dashboard_industry_heatmap_column_rollup (coalesce(country_code, '__all__'), raw_label);

create table if not exists betty_workforce.dashboard_industry_heatmap_count_rollup (
  country_code text,
  level_label text not null,
  industry text not null,
  count integer not null,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_industry_heatmap_count_rollup_scope_uidx
  on betty_workforce.dashboard_industry_heatmap_count_rollup (coalesce(country_code, '__all__'), level_label, industry);

create table if not exists betty_workforce.dashboard_demographic_mix_rollup (
  country_code text,
  mix_type text not null,
  label text not null,
  count integer not null,
  percent integer not null,
  sort_order integer not null,
  refreshed_at timestamptz not null default now()
);

create unique index if not exists dashboard_demographic_mix_rollup_scope_uidx
  on betty_workforce.dashboard_demographic_mix_rollup (coalesce(country_code, '__all__'), mix_type, label);

create table if not exists betty_workforce.dashboard_skills_readiness_rollup (
  country_code text,
  skill_name text not null,
  specialisation_status text,
  proficiency_level text,
  readiness_scope text,
  people_count integer not null,
  sort_order integer not null,
  refreshed_at timestamptz not null default now()
);

create index if not exists dashboard_skills_readiness_rollup_scope_order_idx
  on betty_workforce.dashboard_skills_readiness_rollup (coalesce(country_code, '__all__'), sort_order);

create table if not exists betty_workforce.dashboard_learning_capability_rollup (
  country_code text,
  capability_category text not null,
  capability_confidence text not null,
  capability_rationale text not null,
  capability_review_status text not null,
  enrolment_count integer not null,
  rank_order integer not null,
  refreshed_at timestamptz not null default now()
);

create index if not exists dashboard_learning_capability_rollup_scope_rank_idx
  on betty_workforce.dashboard_learning_capability_rollup (coalesce(country_code, '__all__'), rank_order);

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  truncate table
    betty_workforce.dashboard_country_count_rollup,
    betty_workforce.dashboard_service_line_mix_rollup,
    betty_workforce.dashboard_worker_type_rollup,
    betty_workforce.dashboard_industry_cluster_rollup,
    betty_workforce.dashboard_industry_heatmap_column_rollup,
    betty_workforce.dashboard_industry_heatmap_count_rollup,
    betty_workforce.dashboard_demographic_mix_rollup,
    betty_workforce.dashboard_skills_readiness_rollup,
    betty_workforce.dashboard_learning_capability_rollup;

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
    from betty_workforce.people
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
    join betty_workforce.people p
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
  )
  select s.country_code,
         p.worker_type,
         count(*)::int,
         count(*) filter (where p.worker_type = 'contingent')::int,
         refreshed_at_value
  from scopes s
  join betty_workforce.people p
    on p.worker_type in ('employee', 'contingent')
   and (s.country_code is null or p.country_code = s.country_code)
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
    join betty_workforce.people p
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
    join betty_workforce.people p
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
    join betty_workforce.people p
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
    join betty_workforce.people p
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
    join betty_workforce.people p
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
    join betty_workforce.people p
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

  insert into betty_workforce.dashboard_skills_readiness_rollup (
    country_code,
    skill_name,
    specialisation_status,
    proficiency_level,
    readiness_scope,
    people_count,
    sort_order,
    refreshed_at
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  grouped as (
    select s.country_code,
           sk.skill_name,
           ps.specialisation_status,
           ps.proficiency_level,
           ps.readiness_scope,
           count(distinct ps.person_id)::int as people_count
    from scopes s
    join betty_workforce.people p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.person_skills ps using (person_id)
    join betty_workforce.skills sk using (skill_id)
    where ps.readiness_scope = 'included' or ps.readiness_scope = 'out_of_scope'
    group by 1, 2, 3, 4, 5
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by case readiness_scope when 'included' then 1 when 'out_of_scope' then 2 else 3 end,
                      people_count desc,
                      skill_name
           ) as sort_order
    from grouped
  )
  select country_code, skill_name, specialisation_status, proficiency_level, readiness_scope, people_count, sort_order, refreshed_at_value
  from ranked
  where sort_order <= 12;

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

select betty_workforce.refresh_dashboard_analytics_rollups();
