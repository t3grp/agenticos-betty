-- 061 Restore the classified skill-readiness rollup.
--
-- 009 built dashboard_skills_readiness_rollup from classify_capability_text()
-- (capability, readiness/demand scores, recommended action) and 010 layered
-- evidence/target/trend enrichment on top via the _base/_quality_base chain.
-- 027 (and 035, which copied 027) replaced the top-level
-- refresh_dashboard_analytics_rollups() wholesale, bypassing that chain and
-- inserting skills only where person_skills.readiness_scope is 'included' or
-- 'out_of_scope'. Nothing ever sets readiness_scope off its 'review' default,
-- so the rollup has been empty in prod (264,634 person_skills, all 'review').
--
-- Fix: redefine 035's body (people_current, all other rollups) as
-- refresh_dashboard_analytics_rollups_scoped_base(), and run the 009+010
-- skills logic - retargeted at people_current - after it.
-- Any future migration that redefines refresh_dashboard_analytics_rollups()
-- must keep calling refresh_dashboard_skills_readiness_rollup().

-- 035's body, copied verbatim except: renamed, and TRUNCATE replaced with
-- DELETE. TRUNCATE takes ACCESS EXCLUSIVE until commit, so every dashboard
-- read blocked for the whole refresh; DELETE lets readers keep seeing the
-- previous rows (MVCC) until the new ones commit.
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
  scoped_people as materialized (
    select
      country_code,
      worker_type
    from betty_workforce.scoped_workforce_people
    where country_code in ('SG', 'TH', 'MY', 'ID')
      and in_default_country_scope is true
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

create or replace function betty_workforce.refresh_dashboard_skills_readiness_rollup()
returns void
language plpgsql
-- Row estimates through people_current x scopes x classification are off by
-- 1000x+, and the planner picks nested loops that take ~2 min; hash joins: ~20s.
set enable_nestloop = off
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_skills_readiness_rollup;

  -- Classify each skill once into an analyzed temp table: as a CTE the planner
  -- estimated ~40 classified skills (actual ~1,900) and chose a nested loop
  -- over every person-skill row that never finished.
  drop table if exists pg_temp.skill_class;
  create temp table skill_class on commit drop as
    select sk.skill_id, c.*
    from betty_workforce.skills sk
    cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c;
  analyze skill_class;

  insert into betty_workforce.dashboard_skills_readiness_rollup (
    country_code,
    skill_name,
    specialisation_status,
    proficiency_level,
    readiness_scope,
    people_count,
    sort_order,
    refreshed_at,
    capability_key,
    classification_status,
    classification_confidence,
    classification_rule_version,
    classification_rationale,
    source_signal,
    readiness_score,
    ready_depth,
    mapped_supply,
    specialist_supply,
    market_demand,
    demand_gap,
    learning_support,
    recommended_action,
    confidence_score,
    low_signal_count
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  -- Classify each distinct course once, not once per enrolment per scope.
  course_class as materialized (
    select cr.course_id, c.*
    from betty_workforce.courses cr
    cross join lateral betty_workforce.classify_capability_text(coalesce(cr.course_title, '') || ' ' || coalesce(cr.capability_category, '')) c
  ),
  person_skill as (
    select s.country_code,
           p.person_id,
           c.capability_key,
           c.display_name,
           c.classification_status,
           c.classification_confidence,
           c.classification_rule_version,
           c.classification_rationale,
           c.source_signal,
           coalesce(ps.proficiency_level, 'Unspecified') as proficiency_level,
           case lower(coalesce(ps.proficiency_level, ''))
             when 'master' then 1.0
             when 'expert' then 0.9
             when 'advanced' then 0.7
             when 'intermediate' then 0.4
             when 'beginner' then 0.15
             else 0
           end as proficiency_weight,
           case lower(coalesce(ps.proficiency_level, ''))
             when 'master' then 5
             when 'expert' then 4
             when 'advanced' then 3
             when 'intermediate' then 2
             when 'beginner' then 1
             else 0
           end as proficiency_rank
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.person_skills ps using (person_id)
    join skill_class c using (skill_id)
  ),
  low_signal as (
    select country_code, count(*)::int as low_signal_count
    from person_skill
    where classification_status <> 'auto_classified'
    group by 1
  ),
  person_capability as (
    select distinct on (country_code, person_id, capability_key)
           country_code,
           person_id,
           capability_key,
           display_name,
           classification_status,
           classification_confidence,
           classification_rule_version,
           classification_rationale,
           source_signal,
           proficiency_level,
           proficiency_weight,
           proficiency_rank
    from person_skill
    where classification_status = 'auto_classified'
    order by country_code, person_id, capability_key, proficiency_rank desc, source_signal
  ),
  proficiency_counts as (
    select country_code,
           capability_key,
           display_name,
           classification_status,
           classification_confidence,
           classification_rule_version,
           classification_rationale,
           min(source_signal) as source_signal,
           proficiency_level,
           count(distinct person_id)::int as people_count
    from person_capability
    group by 1, 2, 3, 4, 5, 6, 7, 9
  ),
  capability_supply as (
    select country_code,
           capability_key,
           count(distinct person_id)::int as mapped_supply,
           round(sum(proficiency_weight)::numeric, 2) as ready_depth,
           count(distinct person_id) filter (where proficiency_rank >= 3)::int as specialist_supply
    from person_capability
    group by 1, 2
  ),
  market_demand as (
    select s.country_code,
           c.capability_key,
           count(distinct jps.job_posting_id)::int as market_demand
    from scopes s
    join betty_workforce.job_posting_skills jps on true
    join betty_workforce.job_postings jp using (job_posting_id)
    join betty_workforce.market_sources ms using (market_source_id)
    cross join lateral betty_workforce.classify_capability_text(jps.skill_name_normalized) c
    where c.classification_status = 'auto_classified'
      and (s.country_code is null or ms.source_country = s.country_code)
    group by 1, 2
  ),
  learning_support as (
    select s.country_code,
           c.capability_key,
           count(*) filter (where c.classification_confidence in ('high', 'medium'))::int as learning_support
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join course_class c using (course_id)
    left join betty_workforce.people_current p using (person_id)
    where c.classification_status = 'auto_classified'
      and (p.person_id is null or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code)))
    group by 1, 2
  ),
  enriched as (
    select pc.*,
           cs.mapped_supply,
           cs.ready_depth,
           cs.specialist_supply,
           coalesce(md.market_demand, 0) as market_demand,
           coalesce(ls.learning_support, 0) as learning_support,
           coalesce(l.low_signal_count, 0) as low_signal_count,
           least(100, greatest(0, case
             when coalesce(md.market_demand, 0) = 0 and cs.ready_depth > 0 then 100
             when coalesce(md.market_demand, 0) = 0 then 0
             else round((cs.ready_depth / greatest(md.market_demand, 1)) * 100)::int
           end)) as readiness_score,
           least(100, greatest(55, 100 - least(35, coalesce(l.low_signal_count, 0) / 500))) as confidence_score
    from proficiency_counts pc
    -- NULL country_code is the all-countries scope; `using` would drop it.
    join capability_supply cs
      on cs.country_code is not distinct from pc.country_code and cs.capability_key = pc.capability_key
    left join market_demand md
      on md.country_code is not distinct from pc.country_code and md.capability_key = pc.capability_key
    left join learning_support ls
      on ls.country_code is not distinct from pc.country_code and ls.capability_key = pc.capability_key
    left join low_signal l
      on l.country_code is not distinct from pc.country_code
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by market_demand desc, readiness_score asc, mapped_supply desc, capability_key, proficiency_level
           ) as sort_order
    from enriched
  )
  select country_code,
         display_name,
         case
           when lower(proficiency_level) in ('master', 'expert') then 'Specialized'
           when lower(proficiency_level) = 'advanced' then 'Near Ready'
           when lower(proficiency_level) = 'intermediate' then 'Building'
           when lower(proficiency_level) = 'beginner' then 'Exploration'
           else 'Low Signal'
         end,
         proficiency_level,
         'included',
         people_count,
         sort_order,
         refreshed_at_value,
         capability_key,
         classification_status,
         classification_confidence,
         classification_rule_version,
         classification_rationale,
         source_signal,
         readiness_score,
         ready_depth,
         mapped_supply,
         specialist_supply,
         market_demand,
         market_demand - ready_depth,
         learning_support,
         case
           when confidence_score < 45 or market_demand <= 0 then 'Monitor'
           when market_demand >= 120 and readiness_score < 25 then 'Borrow/Rent'
           when readiness_score >= 70 and market_demand >= 20 then 'Defend'
           when readiness_score >= 30 and learning_support >= 20 then 'Build'
           when market_demand >= 20 and readiness_score < 30 and learning_support < 20 then 'Buy'
           else 'Monitor'
         end,
         confidence_score,
         low_signal_count
  from ranked
  where sort_order <= 40;

  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  -- Classify each distinct course once, not once per enrolment per scope.
  person_skill as materialized (
    select s.country_code,
           p.person_id,
           ps.skill_id,
           c.capability_key,
           coalesce(ps.proficiency_level, 'Unspecified') as proficiency_level,
           coalesce(ps.source_snapshot_date, p.source_snapshot_date, current_date - interval '365 days')::date as source_snapshot_date,
           case lower(coalesce(ps.proficiency_level, ''))
             when 'master' then 5
             when 'expert' then 4
             when 'advanced' then 3
             when 'intermediate' then 2
             when 'beginner' then 1
             else 0
           end as proficiency_rank
    from scopes s
    join betty_workforce.people_current p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.person_skills ps using (person_id)
    join skill_class c using (skill_id)
    where c.classification_status = 'auto_classified'
  ),
  person_capability as materialized (
    select distinct on (country_code, person_id, capability_key)
           country_code,
           person_id,
           skill_id,
           capability_key,
           proficiency_level,
           source_snapshot_date,
           proficiency_rank
    from person_skill
    order by country_code, person_id, capability_key, proficiency_rank desc, source_snapshot_date desc
  ),
  latest_availability as materialized (
    select distinct on (person_id)
           person_id,
           allocation_status
    from betty_workforce.person_availability_signals
    order by person_id, created_at desc
  ),
  quality as materialized (
    select pc.country_code,
           pc.capability_key,
           round(avg(coalesce(se.confidence_score, case pc.proficiency_rank when 5 then 95 when 4 then 90 when 3 then 82 when 2 then 68 when 1 then 55 else 45 end)))::int as evidence_confidence_score,
           min(greatest(0, current_date - coalesce(se.evidence_date, pc.source_snapshot_date, current_date - interval '365 days')::date))::int as evidence_freshness_days,
           count(distinct pv.person_id) filter (where pv.expires_at is null or pv.expires_at >= current_date)::int as validated_supply,
           round(sum(case coalesce(la.allocation_status, 'unknown')
             when 'available_now' then 1.0
             when 'available_soon' then 0.7
             when 'allocated' then 0.2
             else 0.4
           end)::numeric, 2) as available_supply
    from person_capability pc
    left join betty_workforce.skill_evidence_signals se
      on se.person_id = pc.person_id
     and se.skill_id = pc.skill_id
    left join betty_workforce.proficiency_validations pv
      on pv.person_id = pc.person_id
     and pv.skill_id = pc.skill_id
    left join latest_availability la
      on la.person_id = pc.person_id
    group by 1, 2
  ),
  enriched as materialized (
    select q.*,
           coalesce(t.target_readiness_score, 70) as target_readiness_score,
           coalesce(t.minimum_specialist_supply, 0) as minimum_specialist_supply,
           coalesce(t.business_criticality, 3) as business_criticality,
           f.build_capacity_score,
           f.buy_market_supply_score,
           f.borrow_partner_score,
           f.rent_vendor_score
    from quality q
    left join lateral (
      select target_readiness_score, minimum_specialist_supply, business_criticality
      from betty_workforce.role_capability_targets target
      where target.capability_key = q.capability_key
        and (target.country_code is null or target.country_code = q.country_code)
      order by case when target.country_code = q.country_code then 0 else 1 end,
               target.business_criticality desc
      limit 1
    ) t on true
    left join betty_workforce.capability_intervention_feasibility f
      on f.capability_key = q.capability_key
  )
  update betty_workforce.dashboard_skills_readiness_rollup r
  set evidence_confidence_score = greatest(e.evidence_confidence_score, r.confidence_score),
      evidence_freshness_days = e.evidence_freshness_days,
      validated_supply = e.validated_supply,
      available_supply = e.available_supply,
      target_readiness_score = e.target_readiness_score,
      readiness_gap = r.readiness_score - e.target_readiness_score,
      threshold_status = case
        when r.readiness_score >= e.target_readiness_score then 'Above target'
        when r.readiness_score >= e.target_readiness_score - 10 then 'Near target'
        else 'Below target'
      end,
      build_capacity_score = coalesce(e.build_capacity_score, 0),
      buy_market_supply_score = coalesce(e.buy_market_supply_score, 0),
      borrow_partner_score = coalesce(e.borrow_partner_score, 0),
      rent_vendor_score = coalesce(e.rent_vendor_score, 0),
      intervention_feasibility = case
        when greatest(coalesce(e.build_capacity_score, 0), coalesce(e.buy_market_supply_score, 0), coalesce(e.borrow_partner_score, 0), coalesce(e.rent_vendor_score, 0)) >= 75 then 'High'
        when greatest(coalesce(e.build_capacity_score, 0), coalesce(e.buy_market_supply_score, 0), coalesce(e.borrow_partner_score, 0), coalesce(e.rent_vendor_score, 0)) >= 50 then 'Medium'
        else 'Low'
      end
  from enriched e
  where r.capability_key = e.capability_key
    and r.country_code is not distinct from e.country_code;

  update betty_workforce.dashboard_skills_readiness_rollup r
  set previous_readiness_score = s.readiness_score,
      trend_direction = case
        when s.readiness_score is null then 'Flat'
        when r.readiness_score > s.readiness_score then 'Improving'
        when r.readiness_score < s.readiness_score then 'Declining'
        else 'Flat'
      end
  from betty_workforce.dashboard_skills_readiness_snapshots s
  where s.capability_key = r.capability_key
    and s.country_code = coalesce(r.country_code, 'ALL')
    and s.snapshot_date = (
      select max(prior.snapshot_date)
      from betty_workforce.dashboard_skills_readiness_snapshots prior
      where prior.capability_key = r.capability_key
        and prior.country_code = coalesce(r.country_code, 'ALL')
        and prior.snapshot_date < current_date
    );

  insert into betty_workforce.dashboard_skills_readiness_snapshots (
    snapshot_date,
    country_code,
    capability_key,
    readiness_score,
    target_readiness_score,
    readiness_gap,
    mapped_supply,
    available_supply,
    specialist_supply,
    market_demand,
    recommended_action,
    confidence_score
  )
  select current_date,
         coalesce(country_code, 'ALL'),
         capability_key,
         max(readiness_score),
         max(target_readiness_score),
         max(readiness_gap),
         max(mapped_supply),
         round(max(available_supply))::int,
         max(specialist_supply),
         max(market_demand),
         max(recommended_action),
         max(confidence_score)
  from betty_workforce.dashboard_skills_readiness_rollup
  where capability_key is not null
  group by coalesce(country_code, 'ALL'), capability_key
  on conflict (snapshot_date, country_code, capability_key) do update set
    readiness_score = excluded.readiness_score,
    target_readiness_score = excluded.target_readiness_score,
    readiness_gap = excluded.readiness_gap,
    mapped_supply = excluded.mapped_supply,
    available_supply = excluded.available_supply,
    specialist_supply = excluded.specialist_supply,
    market_demand = excluded.market_demand,
    recommended_action = excluded.recommended_action,
    confidence_score = excluded.confidence_score;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_scoped_base();
  perform betty_workforce.refresh_dashboard_skills_readiness_rollup();
end;
$$;

select betty_workforce.refresh_dashboard_analytics_rollups();
