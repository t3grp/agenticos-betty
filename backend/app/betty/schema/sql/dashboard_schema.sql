-- Betty dashboard schema: only what betty-next's /api/dashboard/* routes read.
-- Generated: betty-next migrations applied to a scratch Postgres 16, every object the
-- traced tables/views/functions depend on kept, the rest dropped, then pg_dump -s.
-- See docs/betty/schema-migration.md for the traced table list and how to regenerate.
--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15 (Debian 16.15-1.pgdg12+2)
-- Dumped by pg_dump version 16.15 (Debian 16.15-1.pgdg12+2)


--
-- Name: betty_workforce; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA betty_workforce;


--
-- Name: classify_capability_text(text); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.classify_capability_text(source_text text) RETURNS TABLE(capability_key text, display_name text, classification_status text, classification_confidence text, classification_rule_version text, classification_rationale text, source_signal text)
    LANGUAGE sql STABLE
    AS $$
  with normalized as (
    select betty_workforce.normalize_capability_signal(source_text) as signal
  ),
  low_signal as (
    select signal
    from normalized
    where signal = ''
       or signal ~ '\m(tbd|misc|overview|general|unknown|not provided|n/a|na|other|placeholder)\M'
  ),
  exact_alias as (
    select a.capability_key,
           pc.display_name,
           'auto_classified'::text as classification_status,
           a.classification_confidence,
           a.classification_rule_version,
           a.classification_rationale,
           n.signal
    from normalized n
    join betty_workforce.production_capability_aliases a
      on a.alias_type in ('exact', 'synonym')
     and lower(a.alias_text) = n.signal
    join betty_workforce.production_capabilities pc using (capability_key)
    order by case a.classification_confidence when 'high' then 1 when 'medium' then 2 else 3 end
    limit 1
  ),
  pattern_match as (
    select case
             when n.signal ~ '\m(ai|genai|artificial intelligence|machine learning|mlops|llm|prompt|automation|agentic)\M' then 'AI_ADOPTION'
             when n.signal ~ '\m(aws|azure|gcp|cloud|platform engineering|devops|site reliability)\M' then 'CLOUD_ENGINEERING'
             when n.signal ~ '\m(cyber|security|iam|identity and access|soc|zero trust|threat)\M' then 'CYBERSECURITY'
             when n.signal ~ '\m(data engineering|etl|sql|analytics engineering|data pipeline|bi|business intelligence|dashboard|reporting)\M' then 'DATA_ENGINEERING'
             when n.signal ~ '\m(solution architecture|applications architecture|application architecture|enterprise architecture|integration|architecture estimation)\M' then 'ENTERPRISE_ARCHITECTURE'
             when n.signal ~ '\m(agile|scrum|product delivery|project delivery|program project|sprint|backlog|delivery management)\M' then 'AGILE_DELIVERY'
             when n.signal ~ '\m(leadership|coaching|stakeholder|communication|influencing|presentation|facilitation|change management)\M' then 'LEADERSHIP_COMMUNICATION'
             when n.signal ~ '\m(banking|insurance|capital market|public sector|health|resources|products|communications|media|industry|public safety)\M' then 'INDUSTRY_EXPERTISE'
             when n.signal ~ '\m(sales|pricing|business case|account planning|commercial|pipeline|negotiation|value proposition)\M' then 'COMMERCIAL_ACUMEN'
             else null
           end as capability_key,
           n.signal
    from normalized n
    where not exists (select 1 from exact_alias)
      and not exists (select 1 from low_signal)
  )
  select pc.capability_key,
         pc.display_name,
         'auto_classified',
         case pc.capability_key
           when 'AI_ADOPTION' then 'high'
           when 'CLOUD_ENGINEERING' then 'high'
           when 'CYBERSECURITY' then 'high'
           when 'DATA_ENGINEERING' then 'high'
           when 'ENTERPRISE_ARCHITECTURE' then 'high'
           else 'medium'
         end,
         pc.classification_rule_version,
         pc.display_name || ' production rule matched.',
         pm.signal
  from pattern_match pm
  join betty_workforce.production_capabilities pc using (capability_key)
  where pm.capability_key is not null
  union all
  select capability_key, display_name, classification_status, classification_confidence, classification_rule_version, classification_rationale, signal
  from exact_alias
  union all
  select 'LOW_SIGNAL_UNMAPPED',
         'Low Signal Unmapped',
         'auto_excluded_low_signal',
         'low',
         'skill-readiness-v1',
         'Source label is low-signal and excluded from readiness scoring.',
         signal
  from low_signal
  union all
  select 'LOW_SIGNAL_UNMAPPED',
         'Low Signal Unmapped',
         'auto_unmapped_source_enrichment_required',
         'low',
         'skill-readiness-v1',
         'No production classification rule matched; source enrichment required.',
         signal
  from normalized
  where not exists (select 1 from exact_alias)
    and not exists (select 1 from pattern_match where capability_key is not null)
    and not exists (select 1 from low_signal)
  limit 1;
$$;


--
-- Name: classify_learning_course_text(text); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.classify_learning_course_text(course_title text) RETURNS TABLE(capability_key text, display_name text, classification_status text, classification_confidence text, classification_rule_version text, classification_rationale text, source_signal text)
    LANGUAGE sql STABLE
    AS $$
  with normalized as (
    select betty_workforce.normalize_capability_signal(course_title) as signal
  ),
  rule as (
    select case
             when signal ~ '\m(cyberverse|secure coding|securing delivery|git secure|vulnerability)\M' then 'CYBERSECURITY'
             when signal ~ '\m(is advocate|is through the ages|information security|phishing|scam|guard the gold|protect with permissions|lock and roll|share with care|working securely|workstation tune up|sense and send|infinite scroll|client data protection|cdp insiders)' then 'LEARNING_SECURITY_AWARENESS'
             when signal ~ '\m(cobe|code of business ethics|living our code|integrity|working with governments|conduct counts|unconscious bias|traveling internationally|travelling internationally|doing the right thing|culture matters|how we do business|compliance|ethics|anti-corruption|anti corruption|reach out)\M' then 'LEARNING_COMPLIANCE_ETHICS'
             when signal ~ '\m(njx|new joiner|orientation|polaris chapter|mmp school|immersion|understanding self team|onboarding|induction)\M' then 'LEARNING_ONBOARDING'
             when signal ~ '\m(claude|anthropic|copilot|chatgpt|openai|gemini|nvidia|fde)\M' then 'AI_ADOPTION'
             when signal ~ '\m(telecommunications|telco|utilities|energy|retail|consumer goods|healthcare|hospitals|oil gas|chemicals|semiconductor|government 101|software overview)\M' then 'INDUSTRY_EXPERTISE'
             when signal ~ '\m(contracting|contract|proposal|deal)\M' then 'COMMERCIAL_ACUMEN'
             when signal ~ '\m(gofluent|business english|writing|critical thinking|emotional intelligence|talent discussions)\M' then 'LEADERSHIP_COMMUNICATION'
             when signal ~ '\m(delivery fundamentals|delivery lead fundamentals|delivery methods|method one|managing requirements)\M' then 'AGILE_DELIVERY'
             else null
           end as rule_key,
           signal
    from normalized
  )
  select r.rule_key,
         coalesce(pc.display_name,
                  case r.rule_key
                    when 'LEARNING_SECURITY_AWARENESS' then 'Security Awareness (mandatory)'
                    when 'LEARNING_COMPLIANCE_ETHICS' then 'Compliance and Ethics (mandatory)'
                    when 'LEARNING_ONBOARDING' then 'Onboarding and Orientation'
                  end),
         case when pc.capability_key is null then 'auto_classified_non_capability' else 'auto_classified' end,
         'medium',
         'learning-course-v1',
         case when pc.capability_key is null
              then 'Course matched a mandatory or onboarding learning rule; not a capability.'
              else pc.display_name || ' learning course rule matched.'
         end,
         r.signal
  from rule r
  left join betty_workforce.production_capabilities pc on pc.capability_key = r.rule_key
  where r.rule_key is not null
  union all
  select c.*
  from rule r
  cross join lateral betty_workforce.classify_capability_text(
    regexp_replace(coalesce(course_title, ''), '\moverview\M', ' ', 'gi')
  ) c
  where r.rule_key is null
$$;


--
-- Name: guard_normalized_roster_source_version(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.guard_normalized_roster_source_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if exists (select 1 from betty_workforce.workforce_roster_coverage where source_file_id=old.source_file_id) and
    (old.source_family is distinct from new.source_family or old.snapshot_date is distinct from new.snapshot_date
      or lower(old.file_sha256) is distinct from lower(new.file_sha256)
      or (coalesce(old.metadata->>'normalizedTarget','') <> 'raw_only' and new.metadata->>'normalizedTarget'='raw_only')) then
    raise exception 'Normalized roster source version is immutable; register a distinct source for a revision' using errcode='23514';
  end if;
  return new;
end $$;


--
-- Name: guard_roster_person_reassignment(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.guard_roster_person_reassignment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare old_source betty_workforce.source_files%rowtype;
declare new_source betty_workforce.source_files%rowtype;
begin
  -- Lock both source records in a consistent order before deciding precedence.
  perform 1 from betty_workforce.source_files where source_file_id in (old.source_file_id,new.source_file_id)
    order by source_file_id for share;
  select * into old_source from betty_workforce.source_files where source_file_id=old.source_file_id;
  if not coalesce(old_source.source_family=any(betty_workforce.workforce_roster_families()),false) then return new; end if;
  select * into new_source from betty_workforce.source_files where source_file_id=new.source_file_id;
  if not coalesce(new_source.source_family=any(betty_workforce.workforce_roster_families()),false) then
    raise exception 'Roster identity cannot be replaced by non-roster evidence' using errcode='23514';
  end if;
  if coalesce(new_source.metadata->>'normalizedTarget','')='raw_only' then
    raise exception 'Raw-only evidence cannot replace a normalized roster identity' using errcode='23514';
  end if;
  if old.source_file_id is distinct from new.source_file_id or old.country_code is distinct from new.country_code then
    if new_source.snapshot_date is null or (old_source.snapshot_date is not null and new_source.snapshot_date < old_source.snapshot_date) then
      raise exception 'Older or undated roster cannot replace a newer person snapshot' using errcode='23514';
    end if;
    if new_source.snapshot_date=old_source.snapshot_date and
      (old.country_code is distinct from new.country_code or old_source.source_family is distinct from new_source.source_family
        or lower(old_source.file_sha256) is distinct from lower(new_source.file_sha256)
        or old_source.file_sha256 is null or new_source.file_sha256 is null) then
      raise exception 'Same-date conflicting roster reassignment requires governed revision evidence' using errcode='23514';
    end if;
  end if;
  return new;
end $$;


--
-- Name: normalize_capability_signal(text); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.normalize_capability_signal(source_text text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(lower(coalesce(source_text, '')), '\ba\.?\s*i\.?\b', 'ai', 'g'),
            '\bgen\s+ai\b', 'genai', 'g'
          ),
          '\bamazon web services\b', 'aws', 'g'
        ),
        '[^a-z0-9+#\s/.-]', ' ', 'g'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;


--
-- Name: record_roster_country_coverage(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.record_roster_country_coverage() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  -- Serialize first normalization with source metadata writers in the loader
  -- transaction; FK key-share locks alone do not protect checksum/date fields.
  perform 1 from betty_workforce.source_files where source_file_id=new.source_file_id for share;
  insert into betty_workforce.workforce_roster_coverage(source_file_id,country_code)
  select new.source_file_id,new.country_code from betty_workforce.source_files sf
  where sf.source_file_id=new.source_file_id
    and sf.source_family=any(betty_workforce.workforce_roster_families())
    and coalesce(sf.metadata->>'normalizedTarget','') <> 'raw_only'
    and new.country_code in ('SG','TH','MY','ID')
  on conflict do nothing;
  return new;
end $$;


--
-- Name: refresh_dashboard_analytics_rollups(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_analytics_rollups() RETURNS void
    LANGUAGE plpgsql
    AS $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_scoped_base();
  perform betty_workforce.refresh_dashboard_skills_readiness_rollup();
  perform betty_workforce.refresh_dashboard_learning_capability_rollup();
  perform betty_workforce.refresh_dashboard_worker_type_rollup();
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();
  perform betty_workforce.refresh_dashboard_role_family_comparison_rollup();
end;
$$;


--
-- Name: refresh_dashboard_analytics_rollups_scoped_base(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_analytics_rollups_scoped_base() RETURNS void
    LANGUAGE plpgsql
    AS $_$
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
$_$;


--
-- Name: refresh_dashboard_learning_capability_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_learning_capability_rollup() RETURNS void
    LANGUAGE plpgsql
    AS $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_learning_capability_rollup;

  insert into betty_workforce.dashboard_learning_capability_rollup (
    country_code,
    capability_category,
    capability_confidence,
    capability_rationale,
    capability_review_status,
    enrolment_count,
    rank_order,
    refreshed_at,
    capability_key,
    classification_status,
    classification_rule_version,
    source_signal
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  course_classes as (
    select cr.course_id, c.*
    from betty_workforce.courses cr
    cross join lateral betty_workforce.classify_learning_course_text(coalesce(cr.course_title, '')) c
  ),
  classified as (
    select s.country_code,
           cc.capability_key,
           cc.display_name,
           cc.classification_status,
           cc.classification_confidence,
           cc.classification_rule_version,
           cc.classification_rationale,
           -- One example signal per group; the raw signal is per course.
           min(cc.source_signal) as source_signal,
           count(*)::int as enrolment_count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join course_classes cc using (course_id)
    left join betty_workforce.people p using (person_id)
    where (p.person_id is null and s.country_code is null)
       or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
    group by 1, 2, 3, 4, 5, 6, 7
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by case classification_status
                        when 'auto_classified' then 0
                        when 'auto_classified_non_capability' then 1
                        else 2
                      end,
                      enrolment_count desc,
                      display_name
           ) as rank_order
    from classified
  )
  select country_code,
         display_name,
         classification_confidence,
         classification_rationale,
         classification_status,
         enrolment_count,
         rank_order,
         refreshed_at_value,
         capability_key,
         classification_status,
         classification_rule_version,
         source_signal
  from ranked
  where rank_order <= 20;
end;
$$;


--
-- Name: refresh_dashboard_person_capability_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_person_capability_rollup() RETURNS void
    LANGUAGE plpgsql
    AS $$
begin
  delete from betty_workforce.dashboard_person_capability_rollup;

  insert into betty_workforce.dashboard_person_capability_rollup (
    country_code,
    person_id,
    capability_key,
    capability_name,
    management_level,
    proficiency_weight,
    roster_exited,
    terminated_12m,
    snapshot_date
  )
  select distinct on (p.country_code, p.person_id, sc.capability_key)
         p.country_code,
         p.person_id,
         sc.capability_key,
         sc.display_name,
         p.management_level,
         case lower(coalesce(ps.proficiency_level, ''))
           when 'master' then 1.0
           when 'expert' then 0.9
           when 'advanced' then 0.7
           when 'intermediate' then 0.4
           when 'beginner' then 0.15
           else 0
         end,
         p.roster_exit_snapshot_date is not null,
         coalesce(p.termination_date >= (current_date - interval '12 months'), false),
         current_date
  from betty_workforce.people p
  join betty_workforce.person_skills ps using (person_id)
  join (
    select sk.skill_id, c.capability_key, c.display_name
    from betty_workforce.skills sk
    cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c
    where c.classification_status = 'auto_classified'
  ) sc using (skill_id)
  where p.worker_type = 'employee'
    and p.country_code is not null
  order by p.country_code, p.person_id, sc.capability_key,
           case lower(coalesce(ps.proficiency_level, ''))
             when 'master' then 5 when 'expert' then 4 when 'advanced' then 3
             when 'intermediate' then 2 when 'beginner' then 1 else 0 end desc;
end;
$$;


--
-- Name: refresh_dashboard_role_family_comparison_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_role_family_comparison_rollup() RETURNS void
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: refresh_dashboard_rollups(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_rollups() RETURNS void
    LANGUAGE plpgsql
    AS $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups();
  perform betty_workforce.refresh_dashboard_serving_rollups();
  perform betty_workforce.refresh_dashboard_person_capability_rollup();
end;
$$;


--
-- Name: refresh_dashboard_serving_rollups(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_serving_rollups() RETURNS void
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: refresh_dashboard_skills_readiness_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_skills_readiness_rollup() RETURNS void
    LANGUAGE plpgsql
    SET enable_nestloop TO 'off'
    AS $$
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
  -- 130: proficiency weights and the minimum counted proficiency come from
  -- readiness_rule_settings; defaults below are 083's constants.
  cfg as (
    select coalesce(max(setting_value) filter (where setting_key = 'ready_min_proficiency_rank'), 1) as min_rank,
           coalesce(max(setting_value) filter (where setting_key = 'weight_master'), 1.0) as w5,
           coalesce(max(setting_value) filter (where setting_key = 'weight_expert'), 0.9) as w4,
           coalesce(max(setting_value) filter (where setting_key = 'weight_advanced'), 0.7) as w3,
           coalesce(max(setting_value) filter (where setting_key = 'weight_intermediate'), 0.4) as w2,
           coalesce(max(setting_value) filter (where setting_key = 'weight_beginner'), 0.15) as w1
    from betty_workforce.readiness_rule_settings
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
           case
             when (case lower(coalesce(ps.proficiency_level, ''))
                     when 'master' then 5 when 'expert' then 4 when 'advanced' then 3
                     when 'intermediate' then 2 when 'beginner' then 1 else 0 end) < cfg.min_rank then 0
             else case lower(coalesce(ps.proficiency_level, ''))
               when 'master' then cfg.w5
               when 'expert' then cfg.w4
               when 'advanced' then cfg.w3
               when 'intermediate' then cfg.w2
               when 'beginner' then cfg.w1
               else 0
             end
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
    cross join cfg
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
           -- 083: no classified job-posting demand means readiness is not
           -- measured (NULL), not 100 or 0. Demand > 0 keeps 072's formula.
           case
             when coalesce(md.market_demand, 0) = 0 then null
             else least(100, greatest(0, round((cs.ready_depth / greatest(md.market_demand, 1)) * 100)::int))
           end as readiness_score,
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
             order by market_demand desc, readiness_score asc nulls last, mapped_supply desc, capability_key, proficiency_level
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
  -- 072: no row cap. 061 kept sort_order <= 40, which cut the last-ranked
  -- capability mid-way through its proficiency rows (SG Agile Delivery kept
  -- 1,267 of 1,612 people). Row count is bounded by the classifier taxonomy:
  -- capabilities x proficiency levels x classification variants.
  from ranked;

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
        when r.readiness_score is null then 'Not measured'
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
        when r.readiness_score is null or s.readiness_score is null then 'Flat'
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


--
-- Name: refresh_dashboard_worker_type_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_worker_type_rollup() RETURNS void
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: refresh_dashboard_workforce_scope_rollup(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.refresh_dashboard_workforce_scope_rollup() RETURNS void
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: workforce_roster_families(); Type: FUNCTION; Schema: betty_workforce; Owner: -
--

CREATE FUNCTION betty_workforce.workforce_roster_families() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    AS $$ select array['employee_headcount', 'contingent_workforce']::text[] $$;




--
-- Name: action_planning_scenarios; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.action_planning_scenarios (
    action_planning_scenario_id uuid DEFAULT gen_random_uuid() NOT NULL,
    scenario_name text NOT NULL,
    originating_gap_type text NOT NULL,
    country_scope text DEFAULT 'SG'::text NOT NULL,
    industry_scope text DEFAULT 'all'::text NOT NULL,
    skill_requirement_id uuid,
    skill_id uuid,
    build_count numeric,
    buy_count numeric,
    borrow_count numeric,
    rent_count numeric,
    recommendation text NOT NULL,
    assumptions jsonb DEFAULT '{}'::jsonb NOT NULL,
    reviewer_status text DEFAULT 'draft'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_insights; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.ai_insights (
    ai_insight_id uuid DEFAULT gen_random_uuid() NOT NULL,
    market_trend_id uuid,
    sector_classification_id uuid,
    market_demand_summary text,
    top_roles_by_sector jsonb DEFAULT '[]'::jsonb NOT NULL,
    top_skills_by_sector jsonb DEFAULT '[]'::jsonb NOT NULL,
    emerging_skills jsonb DEFAULT '[]'::jsonb NOT NULL,
    declining_skills jsonb DEFAULT '[]'::jsonb NOT NULL,
    talent_gap_signal text,
    reskilling_recommendation text,
    hiring_recommendation text,
    sector_opportunity_summary text,
    risk_summary text,
    confidence_summary text,
    human_review_queue_item jsonb DEFAULT '{}'::jsonb NOT NULL,
    data_quality_score numeric(5,4),
    data_quality_issues text[] DEFAULT ARRAY[]::text[] NOT NULL,
    synthetic_data_flag boolean DEFAULT false NOT NULL,
    synthetic_data_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_insights_data_quality_score_check CHECK (((data_quality_score >= (0)::numeric) AND (data_quality_score <= (1)::numeric))),
    CONSTRAINT ai_insights_hiring_recommendation_check CHECK ((hiring_recommendation = ANY (ARRAY['hire'::text, 'train'::text, 'redeploy'::text, 'monitor'::text])))
);


--
-- Name: human_reviews; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.human_reviews (
    human_review_id uuid DEFAULT gen_random_uuid() NOT NULL,
    sector_classification_id uuid,
    ai_insight_id uuid,
    review_status text DEFAULT 'pending'::text NOT NULL,
    reviewer_name text,
    reviewed_at timestamp with time zone,
    review_notes text,
    approved_for_public_module boolean DEFAULT false NOT NULL,
    approved_for_internal_module boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT human_review_has_target CHECK (((sector_classification_id IS NOT NULL) OR (ai_insight_id IS NOT NULL))),
    CONSTRAINT human_reviews_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'needs more evidence'::text])))
);


--
-- Name: approved_market_insights; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.approved_market_insights AS
 SELECT ai.ai_insight_id,
    ai.market_trend_id,
    ai.sector_classification_id,
    ai.market_demand_summary,
    ai.top_roles_by_sector,
    ai.top_skills_by_sector,
    ai.emerging_skills,
    ai.declining_skills,
    ai.talent_gap_signal,
    ai.reskilling_recommendation,
    ai.hiring_recommendation,
    ai.sector_opportunity_summary,
    ai.risk_summary,
    ai.confidence_summary,
    hr.review_status,
    hr.approved_for_public_module,
    hr.approved_for_internal_module,
    hr.reviewed_at
   FROM (betty_workforce.ai_insights ai
     JOIN betty_workforce.human_reviews hr ON ((hr.ai_insight_id = ai.ai_insight_id)))
  WHERE ((hr.approved_for_public_module IS TRUE) AND (hr.review_status = 'approved'::text));


--
-- Name: atp_hc_fact; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.atp_hc_fact (
    id integer NOT NULL,
    country character varying(100) NOT NULL,
    org_unit_3 character varying(200),
    management_level character varying(50),
    metric_name character varying(100) NOT NULL,
    fy25 numeric,
    fy26 numeric,
    fy27 numeric,
    source_file_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: atp_hc_fact_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.atp_hc_fact_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: atp_hc_fact_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.atp_hc_fact_id_seq OWNED BY betty_workforce.atp_hc_fact.id;


--
-- Name: external_posting_role_family_mappings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.external_posting_role_family_mappings (
    job_posting_id uuid NOT NULL,
    canonical_role_family_key text NOT NULL,
    source_role_family text,
    job_title_normalized text,
    evidence_skill_names text[] DEFAULT '{}'::text[] NOT NULL,
    evidence_sector text,
    confidence_score numeric DEFAULT 0.5000 NOT NULL,
    review_status text DEFAULT 'pending'::text NOT NULL,
    mapping_method text DEFAULT 'llm'::text NOT NULL,
    mapping_rationale text NOT NULL,
    llm_prompt_version text,
    source_batch_id text,
    mapped_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT external_posting_role_family_mappings_confidence_score_check CHECK (((confidence_score >= (0)::numeric) AND (confidence_score <= (1)::numeric))),
    CONSTRAINT external_posting_role_family_mappings_mapping_method_check CHECK ((mapping_method = ANY (ARRAY['manual'::text, 'deterministic'::text, 'llm'::text]))),
    CONSTRAINT external_posting_role_family_mappings_review_status_check CHECK ((review_status = ANY (ARRAY['approved'::text, 'pending'::text])))
);


--
-- Name: job_postings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.job_postings (
    job_posting_id uuid DEFAULT gen_random_uuid() NOT NULL,
    market_source_id uuid NOT NULL,
    market_company_id uuid,
    duplicate_group_id text,
    job_title_raw text NOT NULL,
    job_title_normalized text,
    role_family text,
    role_level_raw text,
    role_level_normalized text,
    employment_type text,
    work_arrangement text,
    location_raw text,
    location_country character(2),
    location_city text,
    salary_min numeric(14,2),
    salary_max numeric(14,2),
    salary_currency character(3),
    years_experience_min numeric(4,1),
    years_experience_max numeric(4,1),
    education_requirement text,
    certifications_required text[] DEFAULT ARRAY[]::text[] NOT NULL,
    security_clearance_required text DEFAULT 'unknown'::text NOT NULL,
    job_posted_date date,
    job_closing_date date,
    job_status text DEFAULT 'active'::text NOT NULL,
    posting_confidence numeric(5,4) DEFAULT 0.5000 NOT NULL,
    raw_text text,
    source_url text,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    synthetic_data_flag boolean DEFAULT false NOT NULL,
    synthetic_data_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT experience_bounds_are_ordered CHECK (((years_experience_min IS NULL) OR (years_experience_max IS NULL) OR (years_experience_min <= years_experience_max))),
    CONSTRAINT job_postings_employment_type_check CHECK ((employment_type = ANY (ARRAY['full-time'::text, 'contract'::text, 'part-time'::text, 'internship'::text, 'freelance'::text, 'unknown'::text]))),
    CONSTRAINT job_postings_job_status_check CHECK ((job_status = ANY (ARRAY['active'::text, 'expired'::text, 'duplicated'::text, 'unavailable'::text, 'synthetic'::text]))),
    CONSTRAINT job_postings_posting_confidence_check CHECK (((posting_confidence >= (0)::numeric) AND (posting_confidence <= (1)::numeric))),
    CONSTRAINT job_postings_role_level_normalized_check CHECK ((role_level_normalized = ANY (ARRAY['intern'::text, 'associate'::text, 'analyst'::text, 'consultant'::text, 'manager'::text, 'senior manager'::text, 'director'::text, 'executive'::text, 'unknown'::text]))),
    CONSTRAINT job_postings_security_clearance_required_check CHECK ((security_clearance_required = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text]))),
    CONSTRAINT job_postings_work_arrangement_check CHECK ((work_arrangement = ANY (ARRAY['onsite'::text, 'hybrid'::text, 'remote'::text, 'unspecified'::text]))),
    CONSTRAINT salary_bounds_are_ordered CHECK (((salary_min IS NULL) OR (salary_max IS NULL) OR (salary_min <= salary_max)))
);


--
-- Name: market_sources; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.market_sources (
    market_source_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_name text NOT NULL,
    source_type text NOT NULL,
    source_url text,
    source_country character(2) DEFAULT 'SG'::bpchar NOT NULL,
    source_region text DEFAULT 'Singapore-only'::text NOT NULL,
    extraction_date timestamp with time zone DEFAULT now() NOT NULL,
    posting_snapshot_date date,
    extraction_method text NOT NULL,
    raw_html_available boolean DEFAULT false NOT NULL,
    source_confidence numeric(5,4) DEFAULT 0.5000 NOT NULL,
    duplicate_group_id text,
    provenance_notes text,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT market_sources_extraction_method_check CHECK ((extraction_method = ANY (ARRAY['scrape'::text, 'API'::text, 'manual upload'::text, 'synthetic seed'::text, 'human-entered'::text, 'other'::text]))),
    CONSTRAINT market_sources_source_confidence_check CHECK (((source_confidence >= (0)::numeric) AND (source_confidence <= (1)::numeric))),
    CONSTRAINT market_sources_source_type_check CHECK ((source_type = ANY (ARRAY['job portal'::text, 'ATS'::text, 'employer site'::text, 'social platform'::text, 'article'::text, 'forum'::text, 'survey'::text, 'review site'::text, 'synthetic seed'::text, 'other'::text])))
);


--
-- Name: role_family_aliases; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.role_family_aliases (
    role_family_alias_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_system text NOT NULL,
    raw_role_family text NOT NULL,
    canonical_role_family_key text NOT NULL,
    taxonomy_version text DEFAULT 'canonical-role-family-2026-v1'::text NOT NULL,
    mapping_method text NOT NULL,
    confidence_score numeric DEFAULT 0.5000 NOT NULL,
    review_status text DEFAULT 'pending'::text NOT NULL,
    mapping_rationale text NOT NULL,
    llm_prompt_version text,
    source_batch_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT role_family_aliases_confidence_score_check CHECK (((confidence_score >= (0)::numeric) AND (confidence_score <= (1)::numeric))),
    CONSTRAINT role_family_aliases_mapping_method_check CHECK ((mapping_method = ANY (ARRAY['manual'::text, 'deterministic'::text, 'llm'::text]))),
    CONSTRAINT role_family_aliases_review_status_check CHECK ((review_status = ANY (ARRAY['approved'::text, 'pending'::text]))),
    CONSTRAINT role_family_aliases_source_system_check CHECK ((source_system = ANY (ARRAY['internal_people'::text, 'external_postings'::text])))
);


--
-- Name: role_family_taxonomy; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.role_family_taxonomy (
    canonical_role_family_key text NOT NULL,
    display_name text NOT NULL,
    description text NOT NULL,
    taxonomy_version text DEFAULT 'canonical-role-family-2026-v1'::text NOT NULL,
    sort_order integer NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: canonical_external_role_family_demand; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.canonical_external_role_family_demand AS
 SELECT COALESCE(ms.source_country, jp.location_country) AS country_code,
    COALESCE(m.canonical_role_family_key, a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text) AS canonical_role_family_key,
    t.display_name AS canonical_role_family_name,
    (count(DISTINCT jp.job_posting_id))::integer AS external_demand,
    (count(DISTINCT jp.role_family))::integer AS raw_role_family_count,
    (count(*) FILTER (WHERE ((m.job_posting_id IS NULL) AND (a.role_family_alias_id IS NULL))))::integer AS unmapped_posting_count
   FROM ((((betty_workforce.job_postings jp
     LEFT JOIN betty_workforce.market_sources ms USING (market_source_id))
     LEFT JOIN betty_workforce.external_posting_role_family_mappings m USING (job_posting_id))
     LEFT JOIN betty_workforce.role_family_aliases a ON (((a.source_system = 'external_postings'::text) AND (lower(btrim(a.raw_role_family)) = lower(btrim(jp.role_family))) AND (a.taxonomy_version = 'canonical-role-family-2026-v1'::text))))
     LEFT JOIN betty_workforce.role_family_taxonomy t ON ((t.canonical_role_family_key = COALESCE(m.canonical_role_family_key, a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text))))
  WHERE ((jp.role_family IS NOT NULL) AND (NULLIF(btrim(jp.role_family), ''::text) IS NOT NULL))
  GROUP BY COALESCE(ms.source_country, jp.location_country), COALESCE(m.canonical_role_family_key, a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text), t.display_name;


--
-- Name: people; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.people (
    person_id uuid DEFAULT gen_random_uuid() NOT NULL,
    enterprise_id text,
    employee_number text,
    people_key text,
    worker_type text NOT NULL,
    display_name text,
    email text,
    country_code character(2),
    market text,
    org_unit_id uuid,
    supervisor_enterprise_id text,
    job_title text,
    role_family text,
    career_level text,
    management_level text,
    employment_status text,
    hire_date date,
    termination_date date,
    source_snapshot_date date,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    roster_exit_snapshot_date date,
    CONSTRAINT people_has_matching_key CHECK (((enterprise_id IS NOT NULL) OR (employee_number IS NOT NULL) OR (people_key IS NOT NULL))),
    CONSTRAINT people_worker_type_check CHECK ((worker_type = ANY (ARRAY['employee'::text, 'contingent'::text])))
);


--
-- Name: source_files; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.source_files (
    source_file_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_file_name text NOT NULL,
    source_family text NOT NULL,
    snapshot_date date,
    original_url text,
    file_sha256 text,
    file_size_bytes bigint,
    workbook_sheet_count integer DEFAULT 0 NOT NULL,
    raw_row_count integer DEFAULT 0 NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    ingested_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    data_room_asset_id uuid,
    superseded_at timestamp with time zone,
    superseded_by uuid
);


--
-- Name: workforce_roster_coverage; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.workforce_roster_coverage (
    source_file_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    CONSTRAINT workforce_roster_coverage_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'TH'::bpchar, 'MY'::bpchar, 'ID'::bpchar])))
);


--
-- Name: workforce_roster_selection; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.workforce_roster_selection AS
 WITH candidates AS (
         SELECT c.country_code,
            sf.source_family,
            sf.snapshot_date,
            sf.source_file_id,
            COALESCE(NULLIF(lower(sf.file_sha256), ''::text), ('missing:'::text || (sf.source_file_id)::text)) AS version_key,
            max(sf.snapshot_date) OVER (PARTITION BY c.country_code, sf.source_family) AS latest_date
           FROM (betty_workforce.workforce_roster_coverage c
             JOIN betty_workforce.source_files sf USING (source_file_id))
          WHERE ((sf.source_family = ANY (betty_workforce.workforce_roster_families())) AND (sf.snapshot_date IS NOT NULL) AND (COALESCE((sf.metadata ->> 'normalizedTarget'::text), ''::text) <> 'raw_only'::text))
        )
 SELECT country_code,
    source_family,
    snapshot_date,
    array_agg(source_file_id ORDER BY source_file_id) AS source_file_ids,
    (count(DISTINCT version_key))::integer AS source_version_count,
        CASE
            WHEN (count(DISTINCT version_key) = 1) THEN 'ready'::text
            ELSE 'ambiguous'::text
        END AS selection_state
   FROM candidates
  WHERE (snapshot_date = latest_date)
  GROUP BY country_code, source_family, snapshot_date;


--
-- Name: people_current; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.people_current AS
 SELECT p.person_id,
    p.enterprise_id,
    p.employee_number,
    p.people_key,
    p.worker_type,
    p.display_name,
    p.email,
    p.country_code,
    p.market,
    p.org_unit_id,
    p.supervisor_enterprise_id,
    p.job_title,
    p.role_family,
    p.career_level,
    p.management_level,
    p.employment_status,
    p.hire_date,
    p.termination_date,
    p.source_snapshot_date,
    p.source_file_id,
    p.source_row_id,
    p.source_row_payload,
    p.created_at,
    p.updated_at,
    p.roster_exit_snapshot_date
   FROM (betty_workforce.people p
     JOIN betty_workforce.workforce_roster_selection selected ON (((selected.country_code = p.country_code) AND (p.source_file_id = ANY (selected.source_file_ids)))))
  WHERE ((selected.selection_state = 'ready'::text) AND (p.employment_status IS DISTINCT FROM 'separated'::text) AND ((p.termination_date IS NULL) OR (p.termination_date > selected.snapshot_date)));


--
-- Name: canonical_internal_role_family_supply; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.canonical_internal_role_family_supply AS
 SELECT p.country_code,
    COALESCE(a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text) AS canonical_role_family_key,
    t.display_name AS canonical_role_family_name,
    (count(DISTINCT p.person_id))::integer AS internal_supply,
    (count(DISTINCT p.role_family))::integer AS raw_role_family_count,
    (count(*) FILTER (WHERE (a.role_family_alias_id IS NULL)))::integer AS unmapped_people_count
   FROM ((betty_workforce.people_current p
     LEFT JOIN betty_workforce.role_family_aliases a ON (((a.source_system = 'internal_people'::text) AND (lower(btrim(a.raw_role_family)) = lower(btrim(p.role_family))) AND (a.taxonomy_version = 'canonical-role-family-2026-v1'::text))))
     LEFT JOIN betty_workforce.role_family_taxonomy t ON ((t.canonical_role_family_key = COALESCE(a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text))))
  WHERE ((p.worker_type = 'employee'::text) AND (p.role_family IS NOT NULL) AND (NULLIF(btrim(p.role_family), ''::text) IS NOT NULL))
  GROUP BY p.country_code, COALESCE(a.canonical_role_family_key, 'OTHER_UNCLASSIFIED'::text), t.display_name;


--
-- Name: canonical_role_family_comparison; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.canonical_role_family_comparison AS
 SELECT COALESCE(i.country_code, e.country_code) AS country_code,
    COALESCE(i.canonical_role_family_key, e.canonical_role_family_key) AS canonical_role_family_key,
    COALESCE(i.canonical_role_family_name, e.canonical_role_family_name) AS canonical_role_family_name,
    COALESCE(i.internal_supply, 0) AS internal_supply,
    COALESCE(e.external_demand, 0) AS external_demand,
    COALESCE(i.unmapped_people_count, 0) AS unmapped_people_count,
    COALESCE(e.unmapped_posting_count, 0) AS unmapped_posting_count
   FROM (betty_workforce.canonical_internal_role_family_supply i
     FULL JOIN betty_workforce.canonical_external_role_family_demand e ON (((NOT (e.country_code IS DISTINCT FROM i.country_code)) AND (e.canonical_role_family_key = i.canonical_role_family_key))));


--
-- Name: capabilities; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.capabilities (
    capability_id uuid DEFAULT gen_random_uuid() NOT NULL,
    capability_name text NOT NULL,
    detailed_capability_tag text NOT NULL,
    radar_domain text NOT NULL,
    skill_type text NOT NULL,
    capability_description text NOT NULL,
    source_trace text DEFAULT 'Learning Insights Course Name / Session Name classifier'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capabilities_radar_domain_check CHECK ((radar_domain = ANY (ARRAY['AI Adoption'::text, 'Data Literacy'::text, 'Digital Fluency'::text, 'Agile Delivery'::text, 'Customer Centricity'::text, 'Technical'::text, 'Commercial Acumen'::text, 'Leadership'::text, 'Industry Knowledge'::text, 'Collaboration'::text, 'Unknown / needs review'::text]))),
    CONSTRAINT capabilities_skill_type_check CHECK ((skill_type = ANY (ARRAY['hard'::text, 'soft'::text, 'hybrid'::text])))
);


--
-- Name: capability_intervention_feasibility; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.capability_intervention_feasibility (
    capability_key text NOT NULL,
    build_capacity_score integer NOT NULL,
    buy_market_supply_score integer NOT NULL,
    borrow_partner_score integer NOT NULL,
    rent_vendor_score integer NOT NULL,
    estimated_lead_time_weeks integer NOT NULL,
    estimated_cost_band text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capability_intervention_feasibili_buy_market_supply_score_check CHECK (((buy_market_supply_score >= 0) AND (buy_market_supply_score <= 100))),
    CONSTRAINT capability_intervention_feasibility_borrow_partner_score_check CHECK (((borrow_partner_score >= 0) AND (borrow_partner_score <= 100))),
    CONSTRAINT capability_intervention_feasibility_build_capacity_score_check CHECK (((build_capacity_score >= 0) AND (build_capacity_score <= 100))),
    CONSTRAINT capability_intervention_feasibility_estimated_cost_band_check CHECK ((estimated_cost_band = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT capability_intervention_feasibility_rent_vendor_score_check CHECK (((rent_vendor_score >= 0) AND (rent_vendor_score <= 100)))
);


--
-- Name: client_cluster; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.client_cluster (
    cluster text NOT NULL,
    cg text NOT NULL,
    master_client_name text NOT NULL,
    sub_cg text NOT NULL,
    priority text DEFAULT 'Standard'::text NOT NULL,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT client_cluster_has_values CHECK (((NULLIF(btrim(cluster), ''::text) IS NOT NULL) AND (NULLIF(btrim(master_client_name), ''::text) IS NOT NULL))),
    CONSTRAINT client_cluster_priority_check CHECK ((priority = ANY (ARRAY['Priority'::text, 'Standard'::text])))
);


--
-- Name: contingent_assignments; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.contingent_assignments (
    contingent_assignment_id uuid DEFAULT gen_random_uuid() NOT NULL,
    assignment_id text NOT NULL,
    snapshot_date date NOT NULL,
    country_code character(2) NOT NULL,
    status text NOT NULL,
    start_date date,
    current_end_date date,
    job_title text,
    role_family text,
    service_group text,
    org_unit text,
    client_name text,
    project_name text,
    supplier text,
    person_id uuid,
    identity_status text NOT NULL,
    source_file_id uuid NOT NULL,
    source_row_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contingent_assignments_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT contingent_assignments_identity_status_check CHECK ((identity_status = ANY (ARRAY['matched'::text, 'unmatched'::text, 'ambiguous'::text, 'missing'::text])))
);


--
-- Name: country_scope_rules; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.country_scope_rules (
    country_scope_rule_id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code character(2) NOT NULL,
    country_name text NOT NULL,
    default_scope_mode text NOT NULL,
    supervisory_org_match_regex text,
    scope_basis text NOT NULL,
    source_precedence text NOT NULL,
    review_status text DEFAULT 'approved'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT country_scope_rules_default_scope_mode_check CHECK ((default_scope_mode = ANY (ARRAY['supervisory_org_subset'::text, 'country_headcount'::text]))),
    CONSTRAINT country_scope_rules_review_status_check CHECK ((review_status = ANY (ARRAY['approved'::text, 'needs_review'::text])))
);


--
-- Name: course_capability_mappings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.course_capability_mappings (
    course_capability_mapping_id uuid DEFAULT gen_random_uuid() NOT NULL,
    course_id uuid NOT NULL,
    capability_id uuid NOT NULL,
    source_course_title text NOT NULL,
    source_session_title text,
    source_evidence_text text NOT NULL,
    mapping_confidence text NOT NULL,
    mapping_rationale text NOT NULL,
    mapping_source text DEFAULT 'rule_based'::text NOT NULL,
    review_status text DEFAULT 'pending'::text NOT NULL,
    primary_mapping boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT course_capability_mappings_mapping_confidence_check CHECK ((mapping_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT course_capability_mappings_mapping_source_check CHECK ((mapping_source = ANY (ARRAY['rule_based'::text, 'llm_inferred'::text, 'human_reviewed'::text]))),
    CONSTRAINT course_capability_mappings_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: courses; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.courses (
    course_id uuid DEFAULT gen_random_uuid() NOT NULL,
    course_code text,
    course_title text NOT NULL,
    provider text,
    curriculum_area text,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    capability_category text DEFAULT 'Unclassified'::text NOT NULL,
    capability_confidence text DEFAULT 'low'::text NOT NULL,
    capability_rationale text DEFAULT 'No confident rule matched.'::text NOT NULL,
    capability_review_status text DEFAULT 'human_review_required'::text NOT NULL,
    CONSTRAINT courses_capability_confidence_check CHECK ((capability_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT courses_capability_review_status_check CHECK ((capability_review_status = ANY (ARRAY['auto_classified'::text, 'human_review_required'::text])))
);


--
-- Name: dashboard_country_count_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_country_count_rollup (
    country_code text NOT NULL,
    country text NOT NULL,
    headcount integer NOT NULL,
    share integer NOT NULL,
    status text NOT NULL,
    sort_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_demographic_mix_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_demographic_mix_rollup (
    country_code text,
    mix_type text NOT NULL,
    label text NOT NULL,
    count integer NOT NULL,
    percent integer NOT NULL,
    sort_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_headcount_derived_insight_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_headcount_derived_insight_rollup (
    country_key text NOT NULL,
    source_file_id uuid NOT NULL,
    section text NOT NULL,
    label text NOT NULL,
    count integer DEFAULT 0 NOT NULL,
    value numeric,
    percent numeric,
    secondary_value numeric,
    secondary_percent numeric,
    detail text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    row_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_industry_cluster_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_industry_cluster_rollup (
    country_code text,
    leadership_cluster text NOT NULL,
    raw_industry_level_1 text NOT NULL,
    raw_industry text NOT NULL,
    headcount integer NOT NULL,
    requires_human_review boolean NOT NULL,
    source_trace text NOT NULL,
    rank_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_industry_heatmap_column_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_industry_heatmap_column_rollup (
    country_code text,
    raw_label text NOT NULL,
    label text NOT NULL,
    headcount integer NOT NULL,
    rank_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_industry_heatmap_count_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_industry_heatmap_count_rollup (
    country_code text,
    level_label text NOT NULL,
    industry text NOT NULL,
    count integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_job_title_mapping_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_job_title_mapping_rollup (
    job_title_raw text NOT NULL,
    job_title_normalized text NOT NULL,
    posting_count integer NOT NULL,
    latest_posted_date date,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_learning_capability_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_learning_capability_rollup (
    country_code text,
    capability_category text NOT NULL,
    capability_confidence text NOT NULL,
    capability_rationale text NOT NULL,
    capability_review_status text NOT NULL,
    enrolment_count integer NOT NULL,
    rank_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL,
    capability_key text,
    classification_status text,
    classification_rule_version text,
    source_signal text
);


--
-- Name: dashboard_market_sector_job_trends; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_market_sector_job_trends (
    source_country character(2),
    sector text NOT NULL,
    job_title text NOT NULL,
    posted_date date NOT NULL,
    posting_count integer NOT NULL,
    job_total integer NOT NULL,
    job_rank integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_market_source_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_market_source_rollup (
    market_source_id uuid NOT NULL,
    source_name text NOT NULL,
    source_type text NOT NULL,
    source_country character(2),
    posting_snapshot_date date,
    extraction_method text NOT NULL,
    source_confidence numeric(5,4) NOT NULL,
    posting_count integer NOT NULL,
    latest_posted_date date,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_person_capability_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_person_capability_rollup (
    country_code text NOT NULL,
    person_id uuid NOT NULL,
    capability_key text NOT NULL,
    capability_name text NOT NULL,
    management_level text,
    proficiency_weight numeric(6,2) DEFAULT 0 NOT NULL,
    roster_exited boolean DEFAULT false NOT NULL,
    terminated_12m boolean DEFAULT false NOT NULL,
    snapshot_date date NOT NULL
);


--
-- Name: dashboard_profiles; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_profiles (
    dashboard_profile_id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_identifier text NOT NULL,
    profile_name text DEFAULT 'Executive profile'::text NOT NULL,
    module_id text NOT NULL,
    schema_version text DEFAULT 'dashboard-layout-v1'::text NOT NULL,
    layout_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dashboard_profiles_module_check CHECK ((module_id = ANY (ARRAY['m1'::text, 'm2'::text, 'm3'::text, 'm4'::text, 'm5'::text, 'm6'::text, 'm7'::text, 'm8'::text, 'm9'::text]))),
    CONSTRAINT dashboard_profiles_payload_object_check CHECK ((jsonb_typeof(layout_payload) = 'object'::text))
);


--
-- Name: dashboard_role_family_comparison_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_role_family_comparison_rollup (
    country_code character(2),
    canonical_role_family_key text NOT NULL,
    canonical_role_family_name text,
    internal_supply integer NOT NULL,
    external_demand integer NOT NULL,
    unmapped_people_count integer NOT NULL,
    unmapped_posting_count integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_service_line_mix_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_service_line_mix_rollup (
    country_code text,
    service_line text NOT NULL,
    headcount integer NOT NULL,
    share integer NOT NULL,
    rank_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_skills_readiness_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_skills_readiness_rollup (
    country_code text,
    skill_name text NOT NULL,
    specialisation_status text,
    proficiency_level text,
    readiness_scope text,
    people_count integer NOT NULL,
    sort_order integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL,
    capability_key text,
    classification_status text,
    classification_confidence text,
    classification_rule_version text,
    classification_rationale text,
    source_signal text,
    readiness_score integer,
    ready_depth numeric DEFAULT 0 NOT NULL,
    mapped_supply integer DEFAULT 0 NOT NULL,
    specialist_supply integer DEFAULT 0 NOT NULL,
    market_demand integer DEFAULT 0 NOT NULL,
    demand_gap numeric DEFAULT 0 NOT NULL,
    learning_support integer DEFAULT 0 NOT NULL,
    recommended_action text DEFAULT 'Monitor'::text NOT NULL,
    confidence_score integer DEFAULT 0 NOT NULL,
    low_signal_count integer DEFAULT 0 NOT NULL,
    evidence_confidence_score integer DEFAULT 0 NOT NULL,
    evidence_freshness_days integer,
    validated_supply integer DEFAULT 0 NOT NULL,
    available_supply numeric DEFAULT 0 NOT NULL,
    target_readiness_score integer DEFAULT 70 NOT NULL,
    readiness_gap integer,
    threshold_status text DEFAULT 'Not assessed'::text NOT NULL,
    build_capacity_score integer DEFAULT 0 NOT NULL,
    buy_market_supply_score integer DEFAULT 0 NOT NULL,
    borrow_partner_score integer DEFAULT 0 NOT NULL,
    rent_vendor_score integer DEFAULT 0 NOT NULL,
    intervention_feasibility text DEFAULT 'Unknown'::text NOT NULL,
    trend_direction text DEFAULT 'Flat'::text NOT NULL,
    previous_readiness_score integer
);


--
-- Name: dashboard_skills_readiness_snapshots; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_skills_readiness_snapshots (
    snapshot_id uuid DEFAULT gen_random_uuid() NOT NULL,
    snapshot_date date DEFAULT CURRENT_DATE NOT NULL,
    country_code text DEFAULT 'ALL'::text NOT NULL,
    capability_key text NOT NULL,
    readiness_score integer,
    target_readiness_score integer NOT NULL,
    readiness_gap integer,
    mapped_supply integer NOT NULL,
    available_supply integer NOT NULL,
    specialist_supply integer NOT NULL,
    market_demand integer NOT NULL,
    recommended_action text NOT NULL,
    confidence_score integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_worker_type_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_worker_type_rollup (
    country_code text,
    worker_type text NOT NULL,
    headcount integer NOT NULL,
    rent_signal_count integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dashboard_workforce_scope_rollup; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.dashboard_workforce_scope_rollup (
    country_code character(2) NOT NULL,
    country text NOT NULL,
    default_scope_mode text NOT NULL,
    scope_basis text NOT NULL,
    source_headcount integer NOT NULL,
    scoped_headcount integer NOT NULL,
    excluded_headcount integer NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: data_quality_checks; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.data_quality_checks (
    data_quality_check_id uuid DEFAULT gen_random_uuid() NOT NULL,
    check_name text NOT NULL,
    severity text NOT NULL,
    target_table text NOT NULL,
    check_sql text NOT NULL,
    description text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT data_quality_checks_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'error'::text])))
);


--
-- Name: data_quality_findings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.data_quality_findings (
    data_quality_finding_id uuid DEFAULT gen_random_uuid() NOT NULL,
    data_quality_check_id uuid NOT NULL,
    source_file_id uuid,
    raw_row_id uuid,
    target_table text,
    target_record_id uuid,
    finding_payload jsonb NOT NULL,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone
);


--
-- Name: data_room_assets; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.data_room_assets (
    data_room_asset_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_family text NOT NULL,
    folder_path text NOT NULL,
    file_name text NOT NULL,
    country_scope text,
    snapshot_date date,
    fiscal_year text,
    version_label text DEFAULT 'v1'::text NOT NULL,
    owner_name text,
    sensitivity_class text DEFAULT 'restricted'::text NOT NULL,
    source_hash text,
    supersedes_asset_id uuid,
    duplicate_status text DEFAULT 'candidate'::text NOT NULL,
    access_group text DEFAULT 'betty-release1-approved'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT data_room_assets_sensitivity_check CHECK ((sensitivity_class = ANY (ARRAY['non_sensitive'::text, 'personal_data'::text, 'sensitive_personal_data'::text, 'restricted'::text, 'excluded'::text, 'compensation_payroll_excluded'::text])))
);


--
-- Name: demand_roles; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.demand_roles (
    role_id text NOT NULL,
    role_number text,
    country_code character(2) NOT NULL,
    country_name text NOT NULL,
    cluster text,
    deal_client_group text,
    master_client_name text,
    service_group text,
    role_status text NOT NULL,
    fulfillment_channel text NOT NULL,
    demand_type text,
    priority text,
    win_probability_status text,
    skill_category_group text,
    role_job_family_group text,
    quarter text,
    role_start_date date,
    role_end_date date,
    aging_days numeric(10,2),
    is_overdue boolean DEFAULT false NOT NULL,
    is_priority_account boolean DEFAULT false NOT NULL,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT demand_roles_aging_days_check CHECK ((aging_days >= (0)::numeric)),
    CONSTRAINT demand_roles_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'TH'::bpchar, 'ID'::bpchar, 'PH'::bpchar])))
);


--
-- Name: mu_demands; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.mu_demands (
    mu_demand_id bigint NOT NULL,
    role_id text,
    role_number text,
    country_code character(2),
    country_name text,
    market_unit text,
    service_group text,
    cluster text,
    deal_client_group text,
    master_client_name text,
    role_status text,
    fulfillment_channel text,
    snapshot_date date NOT NULL,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mu_demands_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'TH'::bpchar, 'ID'::bpchar, 'PH'::bpchar]))),
    CONSTRAINT mu_demands_not_empty CHECK (((role_id IS NOT NULL) OR (role_number IS NOT NULL) OR (market_unit IS NOT NULL) OR (source_row_payload <> '{}'::jsonb)))
);


--
-- Name: overall_demands; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.overall_demands (
    overall_demand_id bigint NOT NULL,
    role_id text,
    role_number text,
    country_code character(2),
    country_name text,
    cluster text,
    deal_client_group text,
    master_client_name text,
    parent_client_name text,
    service_group text,
    market_unit text,
    deal_market text,
    is_g150 boolean DEFAULT false NOT NULL,
    is_diamond boolean DEFAULT false NOT NULL,
    snapshot_date date NOT NULL,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT overall_demands_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'TH'::bpchar, 'ID'::bpchar, 'PH'::bpchar]))),
    CONSTRAINT overall_demands_not_empty CHECK (((role_id IS NOT NULL) OR (role_number IS NOT NULL) OR (master_client_name IS NOT NULL) OR (source_row_payload <> '{}'::jsonb)))
);


--
-- Name: proactive_demands; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.proactive_demands (
    proactive_demand_id bigint NOT NULL,
    role_id text NOT NULL,
    date_logged date,
    country_name text NOT NULL,
    country_code character(2) GENERATED ALWAYS AS (
CASE country_name
    WHEN 'Singapore'::text THEN 'SG'::character(2)
    WHEN 'Malaysia'::text THEN 'MY'::character(2)
    WHEN 'Thailand'::text THEN 'TH'::character(2)
    WHEN 'Indonesia'::text THEN 'ID'::character(2)
    ELSE NULL::bpchar
END) STORED,
    tpo text,
    service_group text,
    business_case text,
    management_level_group text,
    client_name text,
    cluster text,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT proactive_demands_country_name_check CHECK ((country_name = ANY (ARRAY['Singapore'::text, 'Malaysia'::text, 'Thailand'::text, 'Indonesia'::text])))
);


--
-- Name: ref_fulfillment_channel; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.ref_fulfillment_channel (
    channel text NOT NULL,
    sort_order integer NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ref_supply_status; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.ref_supply_status (
    status text NOT NULL,
    sort_order integer NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: role_skill; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.role_skill (
    role_skill_id bigint NOT NULL,
    role_id text NOT NULL,
    skill text NOT NULL,
    skill_normalized text GENERATED ALWAYS AS (lower(btrim(skill))) STORED,
    skill_category_group text NOT NULL,
    skill_rank text NOT NULL,
    proficiency text,
    parse_confidence numeric(5,4) DEFAULT 1.0000 NOT NULL,
    source_cell_name text,
    source_cell_value text,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT role_skill_parse_confidence_check CHECK (((parse_confidence >= (0)::numeric) AND (parse_confidence <= (1)::numeric))),
    CONSTRAINT role_skill_proficiency_check CHECK ((proficiency = ANY (ARRAY['P1'::text, 'P2'::text, 'P3'::text, 'P4'::text, 'P5'::text]))),
    CONSTRAINT role_skill_skill_rank_check CHECK ((skill_rank = ANY (ARRAY['primary'::text, 'secondary'::text, 'other'::text])))
);


--
-- Name: ddss_demand_acceptance_matrix; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.ddss_demand_acceptance_matrix AS
 SELECT 'demand_roles_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (4360)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'overall_demands_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (4938)::numeric AS expected_value
   FROM betty_workforce.overall_demands
UNION ALL
 SELECT 'mu_demands_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (3782)::numeric AS expected_value
   FROM betty_workforce.mu_demands
UNION ALL
 SELECT 'proactive_demands_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (44)::numeric AS expected_value
   FROM betty_workforce.proactive_demands
UNION ALL
 SELECT 'client_cluster_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (300)::numeric AS expected_value
   FROM betty_workforce.client_cluster
UNION ALL
 SELECT 'client_cluster_priority_count'::text AS check_name,
    (count(*) FILTER (WHERE (client_cluster.priority = 'Priority'::text)))::numeric AS actual_value,
    (101)::numeric AS expected_value
   FROM betty_workforce.client_cluster
UNION ALL
 SELECT 'overdue_role_count'::text AS check_name,
    (count(*) FILTER (WHERE demand_roles.is_overdue))::numeric AS actual_value,
    (90)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'critical_priority_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.priority = 'Critical'::text)))::numeric AS actual_value,
    (49)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'high_priority_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.priority = 'High'::text)))::numeric AS actual_value,
    (375)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'supply_status_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (7)::numeric AS expected_value
   FROM betty_workforce.ref_supply_status
UNION ALL
 SELECT 'fulfillment_channel_count'::text AS check_name,
    (count(*))::numeric AS actual_value,
    (3)::numeric AS expected_value
   FROM betty_workforce.ref_fulfillment_channel
UNION ALL
 SELECT 'demand_roles_country_my_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.country_code = 'MY'::bpchar)))::numeric AS actual_value,
    (1777)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_country_sg_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.country_code = 'SG'::bpchar)))::numeric AS actual_value,
    (1207)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_country_th_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.country_code = 'TH'::bpchar)))::numeric AS actual_value,
    (1053)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_country_id_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.country_code = 'ID'::bpchar)))::numeric AS actual_value,
    (315)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_country_ph_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.country_code = 'PH'::bpchar)))::numeric AS actual_value,
    (8)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_status_gap_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.role_status = 'GAP'::text)))::numeric AS actual_value,
    (2388)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_status_proposed_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.role_status = 'Proposed'::text)))::numeric AS actual_value,
    (1059)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_status_confirming_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.role_status = 'Confirming'::text)))::numeric AS actual_value,
    (580)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_channel_internal_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.fulfillment_channel = 'Internal'::text)))::numeric AS actual_value,
    (2978)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_channel_recruiting_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.fulfillment_channel = 'Recruiting'::text)))::numeric AS actual_value,
    (953)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'demand_roles_channel_contractor_count'::text AS check_name,
    (count(*) FILTER (WHERE (demand_roles.fulfillment_channel = 'Contractor'::text)))::numeric AS actual_value,
    (429)::numeric AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'mean_aging_days'::text AS check_name,
    COALESCE(round(avg(demand_roles.aging_days), 1), (0)::numeric) AS actual_value,
    65.9 AS expected_value
   FROM betty_workforce.demand_roles
UNION ALL
 SELECT 'role_skill_parse_coverage_percent_min'::text AS check_name,
    COALESCE(round((((count(DISTINCT role_skill.role_id) FILTER (WHERE (role_skill.parse_confidence >= 0.99)))::numeric / GREATEST(( SELECT (count(*))::numeric AS count
           FROM betty_workforce.demand_roles), (1)::numeric)) * (100)::numeric), 1), (0)::numeric) AS actual_value,
    (99)::numeric AS expected_value
   FROM betty_workforce.role_skill
UNION ALL
 SELECT 'role_skill_architecture_count'::text AS check_name,
    (count(DISTINCT role_skill.role_id) FILTER (WHERE (role_skill.skill_category_group = 'Architecture'::text)))::numeric AS actual_value,
    (776)::numeric AS expected_value
   FROM betty_workforce.role_skill
UNION ALL
 SELECT 'role_skill_sap_count'::text AS check_name,
    (count(DISTINCT role_skill.role_id) FILTER (WHERE (role_skill.skill_category_group = 'SAP'::text)))::numeric AS actual_value,
    (290)::numeric AS expected_value
   FROM betty_workforce.role_skill
UNION ALL
 SELECT 'role_skill_ai_data_count'::text AS check_name,
    (count(DISTINCT role_skill.role_id) FILTER (WHERE (role_skill.skill_category_group = 'AI & Data'::text)))::numeric AS actual_value,
    (257)::numeric AS expected_value
   FROM betty_workforce.role_skill;


--
-- Name: fy27_business_line_strategy; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.fy27_business_line_strategy (
    country_scope character(2) NOT NULL,
    business_line_code text NOT NULL,
    business_line_label text NOT NULL,
    display_order integer NOT NULL,
    revenue_target_text text NOT NULL,
    revenue_from_usd_m numeric,
    revenue_to_usd_m numeric,
    target_fiscal_year text,
    growth_multiple numeric,
    growth_yoy_pct numeric,
    context text,
    key_programmes text[] DEFAULT '{}'::text[] NOT NULL,
    key_accounts text[] DEFAULT '{}'::text[] NOT NULL,
    focus_areas text[] DEFAULT '{}'::text[] NOT NULL,
    top_capabilities text[] DEFAULT '{}'::text[] NOT NULL,
    risk_signal text,
    scope_note text NOT NULL,
    source_title text NOT NULL,
    source_kb_document_id uuid,
    source_content_hash text NOT NULL,
    source_locator text,
    loaded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fy27_business_line_strategy_country_scope_check CHECK ((country_scope = ANY (ARRAY['SG'::bpchar, 'TH'::bpchar, 'MY'::bpchar, 'ID'::bpchar])))
);


--
-- Name: headcount_workbook_diagnostics; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.headcount_workbook_diagnostics (
    source_file_id uuid NOT NULL,
    scope text NOT NULL,
    payload jsonb NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT headcount_workbook_diagnostics_scope_check CHECK ((scope = ANY (ARRAY['ALL'::text, 'ID'::text, 'MY'::text, 'SG'::text, 'TH'::text])))
);


--
-- Name: industry_cluster_mappings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.industry_cluster_mappings (
    industry_cluster_mapping_id uuid DEFAULT gen_random_uuid() NOT NULL,
    raw_industry_level_1_pattern text,
    raw_industry_pattern text,
    leadership_cluster text NOT NULL,
    mapping_confidence text DEFAULT 'medium'::text NOT NULL,
    mapping_rationale text NOT NULL,
    review_status text DEFAULT 'approved'::text NOT NULL,
    source_trace text DEFAULT 'people.source_row_payload'::text NOT NULL,
    mapping_priority integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT industry_cluster_mappings_leadership_cluster_check CHECK ((leadership_cluster = ANY (ARRAY['MNC'::text, 'HMPS'::text, 'BIG'::text]))),
    CONSTRAINT industry_cluster_mappings_mapping_confidence_check CHECK ((mapping_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT industry_cluster_mappings_review_status_check CHECK ((review_status = ANY (ARRAY['approved'::text, 'needs_review'::text])))
);


--
-- Name: insight_card_stream; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.insight_card_stream AS
SELECT
    NULL::uuid AS insight_card_id,
    NULL::text AS module_name,
    NULL::text AS headline,
    NULL::text AS evidence_summary,
    NULL::text AS recommended_action,
    NULL::text AS confidence_label,
    NULL::numeric AS severity_score,
    NULL::text AS country_scope,
    NULL::text AS industry_scope,
    NULL::text AS rbac_scope,
    NULL::text AS validation_status,
    NULL::text[] AS why_paths;


--
-- Name: insight_cards; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.insight_cards (
    insight_card_id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_name text NOT NULL,
    headline text NOT NULL,
    evidence_summary text NOT NULL,
    recommended_action text NOT NULL,
    confidence_label text DEFAULT 'medium'::text NOT NULL,
    severity_score numeric DEFAULT 0.5 NOT NULL,
    country_scope text DEFAULT 'SG'::text NOT NULL,
    industry_scope text DEFAULT 'all'::text NOT NULL,
    rbac_scope text DEFAULT 'executive_rollup'::text NOT NULL,
    validation_status text DEFAULT 'draft'::text NOT NULL,
    approved_for_executive boolean DEFAULT false NOT NULL,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_key text
);


--
-- Name: insight_provenance_links; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.insight_provenance_links (
    insight_provenance_link_id uuid DEFAULT gen_random_uuid() NOT NULL,
    insight_card_id uuid NOT NULL,
    link_order integer NOT NULL,
    evidence_type text NOT NULL,
    source_table text,
    source_record_id uuid,
    source_file_id uuid,
    raw_row_id uuid,
    transformation_name text,
    validation_status text DEFAULT 'unreviewed'::text NOT NULL,
    reviewer_name text,
    why_path text NOT NULL,
    rbac_safe_summary text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_key text
);


--
-- Name: job_posting_skills; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.job_posting_skills (
    job_posting_skill_id uuid DEFAULT gen_random_uuid() NOT NULL,
    job_posting_id uuid NOT NULL,
    skill_id uuid,
    skill_name_raw text NOT NULL,
    skill_name_normalized text NOT NULL,
    skill_category text,
    skill_type text DEFAULT 'implied'::text NOT NULL,
    skill_priority text DEFAULT 'unknown'::text NOT NULL,
    skill_confidence numeric(5,4) DEFAULT 0.5000 NOT NULL,
    tool_or_platform text,
    programming_language text,
    framework_or_methodology text,
    domain_knowledge text,
    ai_related_flag boolean DEFAULT false NOT NULL,
    data_related_flag boolean DEFAULT false NOT NULL,
    cloud_related_flag boolean DEFAULT false NOT NULL,
    security_related_flag boolean DEFAULT false NOT NULL,
    skill_cluster text,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT job_posting_skills_skill_category_check CHECK ((skill_category = ANY (ARRAY['technical'::text, 'functional'::text, 'industry'::text, 'leadership'::text, 'AI'::text, 'data'::text, 'cloud'::text, 'security'::text, 'other'::text]))),
    CONSTRAINT job_posting_skills_skill_confidence_check CHECK (((skill_confidence >= (0)::numeric) AND (skill_confidence <= (1)::numeric))),
    CONSTRAINT job_posting_skills_skill_priority_check CHECK ((skill_priority = ANY (ARRAY['critical'::text, 'important'::text, 'optional'::text, 'unknown'::text]))),
    CONSTRAINT job_posting_skills_skill_type_check CHECK ((skill_type = ANY (ARRAY['required'::text, 'preferred'::text, 'implied'::text])))
);


--
-- Name: learning_enrolments; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.learning_enrolments (
    enrolment_id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid,
    course_id uuid NOT NULL,
    session_id uuid,
    transaction_date date,
    enrolment_date date,
    completion_date date,
    completion_status text,
    learning_hours numeric(8,2),
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: learning_sessions; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.learning_sessions (
    session_id uuid DEFAULT gen_random_uuid() NOT NULL,
    course_id uuid NOT NULL,
    session_code text,
    session_title text,
    session_start_date date,
    session_end_date date,
    delivery_mode text,
    country_code character(2),
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_attrition_retention_fact; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m1_attrition_retention_fact (
    id bigint NOT NULL,
    country text NOT NULL,
    sup_org_l2 text,
    reinvention_partner text,
    management_level_group text,
    headcount integer,
    voluntary_attrition_3m numeric,
    involuntary_attrition_3m numeric,
    kt_voluntary_attrition_3m numeric,
    source_file_id uuid,
    source_row_id uuid,
    sheet_name text NOT NULL,
    source_row_number integer NOT NULL,
    as_of_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_attrition_retention_fact_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.m1_attrition_retention_fact_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: m1_attrition_retention_fact_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.m1_attrition_retention_fact_id_seq OWNED BY betty_workforce.m1_attrition_retention_fact.id;


--
-- Name: m1_oaob_campus_yield; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m1_oaob_campus_yield (
    id bigint NOT NULL,
    stage text NOT NULL,
    candidates integer,
    yield_rate numeric,
    source_file_id uuid,
    source_row_id uuid,
    sheet_name text NOT NULL,
    source_row_number integer NOT NULL,
    as_of_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_oaob_campus_yield_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.m1_oaob_campus_yield_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: m1_oaob_campus_yield_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.m1_oaob_campus_yield_id_seq OWNED BY betty_workforce.m1_oaob_campus_yield.id;


--
-- Name: m1_oaob_cost_per_hire; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m1_oaob_cost_per_hire (
    id bigint NOT NULL,
    cut_type text NOT NULL,
    segment text NOT NULL,
    hires integer,
    total_cph_spend numeric,
    cost_per_hire numeric,
    currency text DEFAULT 'SGD'::text NOT NULL,
    source_file_id uuid,
    source_row_id uuid,
    sheet_name text NOT NULL,
    source_row_number integer NOT NULL,
    as_of_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_oaob_cost_per_hire_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.m1_oaob_cost_per_hire_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: m1_oaob_cost_per_hire_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.m1_oaob_cost_per_hire_id_seq OWNED BY betty_workforce.m1_oaob_cost_per_hire.id;


--
-- Name: m1_oaob_hiring_fact; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m1_oaob_hiring_fact (
    id bigint NOT NULL,
    country text,
    requisition_number text,
    career_track text,
    management_level text,
    management_level_group text,
    job_profile text,
    job_type text,
    action_reason text,
    candidate_id text,
    gender text,
    step text,
    status text,
    hire_type text,
    application_date date,
    offer_delivery_date date,
    accepted_date date,
    start_date date,
    month text,
    recruiting_requisition_flag text,
    supervisory_org_level_1 text,
    skill text,
    primary_skill text,
    service_group_level_1 text,
    job_family text,
    reinvention_partner text,
    source_file_id uuid,
    source_row_id uuid,
    sheet_name text NOT NULL,
    source_row_number integer NOT NULL,
    as_of_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_oaob_hiring_fact_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.m1_oaob_hiring_fact_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: m1_oaob_hiring_fact_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.m1_oaob_hiring_fact_id_seq OWNED BY betty_workforce.m1_oaob_hiring_fact.id;


--
-- Name: m1_oaob_market_competitive_offer; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m1_oaob_market_competitive_offer (
    id bigint NOT NULL,
    management_level_group text NOT NULL,
    hires integer,
    hires_at_market_competitive integer,
    offer_acceptance_rate numeric,
    remarks text,
    source_file_id uuid,
    source_row_id uuid,
    sheet_name text NOT NULL,
    source_row_number integer NOT NULL,
    as_of_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: m1_oaob_market_competitive_offer_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.m1_oaob_market_competitive_offer_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: m1_oaob_market_competitive_offer_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.m1_oaob_market_competitive_offer_id_seq OWNED BY betty_workforce.m1_oaob_market_competitive_offer.id;


--
-- Name: m4_competitor_watch; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_competitor_watch (
    m4_competitor_watch_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    competitor_name text NOT NULL,
    sector_tag text NOT NULL,
    talent_flow_share numeric(8,4),
    evp_summary text,
    demand_overlap_count integer DEFAULT 0 NOT NULL,
    boolean_search text,
    sensitive_payload_redacted boolean DEFAULT true NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_competitor_watch_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_competitor_watch_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_competitor_watch_sector_tag_check CHECK ((sector_tag = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text, 'Other'::text])))
);


--
-- Name: m4_country_metrics; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_country_metrics (
    m4_country_metric_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    employee_count integer,
    hire_count integer,
    departure_count integer,
    attrition_rate numeric(8,4),
    open_job_count integer,
    one_year_growth_rate numeric(8,4),
    net_change integer,
    median_experience_years numeric(8,2),
    metric_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_country_metrics_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_country_metrics_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar])))
);


--
-- Name: m4_glassdoor_reviews; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_glassdoor_reviews (
    m4_glassdoor_review_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    review_id text NOT NULL,
    review_datetime timestamp with time zone NOT NULL,
    company_name text NOT NULL,
    location text NOT NULL,
    job_title text,
    is_current_job boolean,
    length_of_employment_years numeric(8,2),
    language_code text,
    summary text,
    pros text,
    cons text,
    advice text,
    rating_overall numeric(4,2) NOT NULL,
    rating_work_life_balance numeric(4,2),
    rating_culture_and_values numeric(4,2),
    rating_diversity_and_inclusion numeric(4,2),
    rating_career_opportunities numeric(4,2),
    rating_compensation_and_benefits numeric(4,2),
    rating_senior_leadership numeric(4,2),
    rating_business_outlook text,
    rating_ceo text,
    rating_recommend_to_friend text,
    review_url text,
    source_actor text,
    source_run_id text,
    source_dataset_id text,
    source_sort text,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    employment_status text,
    job_ending_year integer,
    job_title_id bigint,
    location_id bigint,
    location_type text,
    division_name text,
    division_link text,
    helpful_count integer,
    unhelpful_count integer,
    is_featured boolean,
    original_language_code text,
    summary_original text,
    pros_original text,
    cons_original text,
    advice_original text,
    employer_id integer,
    employer_name text,
    has_employer_response boolean,
    employer_responses jsonb,
    is_covid19 boolean,
    is_legal boolean,
    is_language_mismatch boolean,
    flagging_disabled boolean,
    translation_method text,
    related_structures jsonb,
    review_detail_path text,
    glassdoor_tld_id integer,
    scraped_at timestamp with time zone,
    raw_record jsonb,
    CONSTRAINT m4_glassdoor_reviews_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_glassdoor_reviews_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_glassdoor_reviews_rating_career_opportunities_check CHECK (((rating_career_opportunities >= (1)::numeric) AND (rating_career_opportunities <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_compensation_and_benefits_check CHECK (((rating_compensation_and_benefits >= (1)::numeric) AND (rating_compensation_and_benefits <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_culture_and_values_check CHECK (((rating_culture_and_values >= (1)::numeric) AND (rating_culture_and_values <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_diversity_and_inclusion_check CHECK (((rating_diversity_and_inclusion >= (1)::numeric) AND (rating_diversity_and_inclusion <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_overall_check CHECK (((rating_overall >= (1)::numeric) AND (rating_overall <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_senior_leadership_check CHECK (((rating_senior_leadership >= (1)::numeric) AND (rating_senior_leadership <= (5)::numeric))),
    CONSTRAINT m4_glassdoor_reviews_rating_work_life_balance_check CHECK (((rating_work_life_balance >= (1)::numeric) AND (rating_work_life_balance <= (5)::numeric)))
);


--
-- Name: m4_market_ingestion_batches; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_market_ingestion_batches (
    m4_batch_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_name text NOT NULL,
    source_file_name text NOT NULL,
    source_family text NOT NULL,
    source_country character(2),
    as_of_date date NOT NULL,
    source_version text DEFAULT 'm4-2026-v1'::text NOT NULL,
    source_checksum text,
    raw_record_count integer DEFAULT 0 NOT NULL,
    loaded_record_count integer DEFAULT 0 NOT NULL,
    dropped_record_count integer DEFAULT 0 NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    reviewer_name text,
    reviewed_at timestamp with time zone,
    review_notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_market_ingestion_batches_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_market_ingestion_batches_no_silent_drops CHECK ((dropped_record_count = 0)),
    CONSTRAINT m4_market_ingestion_batches_source_country_check CHECK ((source_country = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_market_ingestion_batches_source_family_check CHECK ((source_family = ANY (ARRAY['linkedin_talent_insights'::text, 'michaelpage_talent_trends'::text, 'talent_dashboard_reference'::text, 'ddss_competitor_watch'::text, 'glassdoor_reviews'::text, 'other'::text])))
);


--
-- Name: m4_ranked_signals; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_ranked_signals (
    m4_ranked_signal_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    signal_type text NOT NULL,
    label text NOT NULL,
    value_count integer NOT NULL,
    rank_order integer NOT NULL,
    sector_tag text,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_ranked_signals_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_ranked_signals_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_ranked_signals_signal_type_check CHECK ((signal_type = ANY (ARRAY['skill'::text, 'school'::text, 'title'::text, 'function'::text, 'industry'::text])))
);


--
-- Name: m4_sentiment_signals; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_sentiment_signals (
    m4_sentiment_signal_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    sentiment_topic text NOT NULL,
    metric_label text NOT NULL,
    metric_value numeric(8,4) NOT NULL,
    denominator_label text NOT NULL,
    reason_category text,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_sentiment_signals_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_sentiment_signals_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar])))
);


--
-- Name: m4_talent_flow; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_talent_flow (
    m4_talent_flow_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    company_name text NOT NULL,
    flow_direction text NOT NULL,
    flow_count integer NOT NULL,
    net_change integer DEFAULT 0 NOT NULL,
    sector_tag text NOT NULL,
    sector_confidence numeric(5,4) DEFAULT 0.5000 NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_talent_flow_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_talent_flow_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_talent_flow_flow_direction_check CHECK ((flow_direction = ANY (ARRAY['winning_from'::text, 'losing_to'::text]))),
    CONSTRAINT m4_talent_flow_sector_tag_check CHECK ((sector_tag = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text, 'Other'::text])))
);


--
-- Name: m4_tension_scores; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_tension_scores (
    m4_tension_score_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    sector_tag text NOT NULL,
    skill_category text NOT NULL,
    recruiting_urgency_score integer NOT NULL,
    poaching_intensity_score integer NOT NULL,
    tension_score integer NOT NULL,
    action_horizon text NOT NULL,
    recommended_action text NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_tension_scores_action_horizon_check CHECK ((action_horizon = ANY (ARRAY['immediate'::text, '90-day'::text, 'strategic'::text, 'watch'::text]))),
    CONSTRAINT m4_tension_scores_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_tension_scores_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar]))),
    CONSTRAINT m4_tension_scores_poaching_intensity_score_check CHECK (((poaching_intensity_score >= 0) AND (poaching_intensity_score <= 100))),
    CONSTRAINT m4_tension_scores_recruiting_urgency_score_check CHECK (((recruiting_urgency_score >= 0) AND (recruiting_urgency_score <= 100))),
    CONSTRAINT m4_tension_scores_sector_tag_check CHECK ((sector_tag = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text, 'Other'::text]))),
    CONSTRAINT m4_tension_scores_tension_score_check CHECK (((tension_score >= 0) AND (tension_score <= 100)))
);


--
-- Name: m4_workforce_locations; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_workforce_locations (
    m4_workforce_location_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    location_name text NOT NULL,
    location_type text,
    rank_order integer DEFAULT 0 NOT NULL,
    employee_count integer,
    employee_share numeric(8,4),
    one_year_growth_rate numeric(10,4),
    one_year_hire_count integer,
    departure_count integer,
    hire_count integer,
    hire_departure_ratio numeric(10,2),
    net_change integer,
    attrition_rate numeric(8,4),
    sensitive_payload_redacted boolean DEFAULT true NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_workforce_locations_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_workforce_locations_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar])))
);


--
-- Name: m4_workforce_trend; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.m4_workforce_trend (
    m4_workforce_trend_id uuid DEFAULT gen_random_uuid() NOT NULL,
    m4_batch_id uuid NOT NULL,
    country_code character(2) NOT NULL,
    employee_count integer,
    six_month_growth_rate numeric(10,4),
    one_year_growth_rate numeric(10,4),
    hire_count integer,
    departure_count integer,
    net_change integer,
    top_functions jsonb DEFAULT '[]'::jsonb NOT NULL,
    fastest_growing_functions jsonb DEFAULT '[]'::jsonb NOT NULL,
    top_hire_sources jsonb DEFAULT '[]'::jsonb NOT NULL,
    top_departure_destinations jsonb DEFAULT '[]'::jsonb NOT NULL,
    sensitive_payload_redacted boolean DEFAULT true NOT NULL,
    approval_status text DEFAULT 'review_required'::text NOT NULL,
    source_file_name text NOT NULL,
    as_of_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT m4_workforce_trend_approval_status_check CHECK ((approval_status = ANY (ARRAY['review_required'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT m4_workforce_trend_country_code_check CHECK ((country_code = ANY (ARRAY['SG'::bpchar, 'MY'::bpchar, 'ID'::bpchar, 'TH'::bpchar])))
);


--
-- Name: market_companies; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.market_companies (
    market_company_id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_name text NOT NULL,
    company_normalized_name text NOT NULL,
    company_domain text,
    company_industry_raw text,
    company_industry_normalized text,
    company_size_band text,
    company_country character(2),
    company_location text,
    is_mnc text DEFAULT 'unknown'::text NOT NULL,
    is_glc text DEFAULT 'unknown'::text NOT NULL,
    is_government_or_public_sector text DEFAULT 'unknown'::text NOT NULL,
    company_sector_tag text DEFAULT 'Other'::text NOT NULL,
    company_sector_confidence numeric(5,4) DEFAULT 0.5000 NOT NULL,
    company_sector_reasoning text,
    requires_human_review boolean DEFAULT true NOT NULL,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT market_companies_company_sector_confidence_check CHECK (((company_sector_confidence >= (0)::numeric) AND (company_sector_confidence <= (1)::numeric))),
    CONSTRAINT market_companies_company_sector_tag_check CHECK ((company_sector_tag = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text, 'Other'::text]))),
    CONSTRAINT market_companies_company_size_band_check CHECK ((company_size_band = ANY (ARRAY['startup'::text, 'SME'::text, 'enterprise'::text, 'MNC'::text, 'government-linked'::text, 'unknown'::text]))),
    CONSTRAINT market_companies_is_glc_check CHECK ((is_glc = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text]))),
    CONSTRAINT market_companies_is_government_or_public_sector_check CHECK ((is_government_or_public_sector = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text]))),
    CONSTRAINT market_companies_is_mnc_check CHECK ((is_mnc = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text])))
);


--
-- Name: market_trends; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.market_trends (
    market_trend_id uuid DEFAULT gen_random_uuid() NOT NULL,
    trend_window text NOT NULL,
    window_start_date date NOT NULL,
    window_end_date date NOT NULL,
    priority_sector text,
    role_family text,
    skill_id uuid,
    skill_name_normalized text,
    posting_count integer DEFAULT 0 NOT NULL,
    unique_company_count integer DEFAULT 0 NOT NULL,
    unique_role_count integer DEFAULT 0 NOT NULL,
    skill_mention_count integer DEFAULT 0 NOT NULL,
    sector_posting_count integer DEFAULT 0 NOT NULL,
    growth_rate_vs_previous_window numeric(8,4),
    newly_emerging_skill_flag boolean DEFAULT false NOT NULL,
    declining_skill_flag boolean DEFAULT false NOT NULL,
    hot_role_flag boolean DEFAULT false NOT NULL,
    market_momentum_score numeric(8,4),
    trend_summary text,
    recommended_attention_level text DEFAULT 'watch'::text NOT NULL,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT market_trend_window_dates_are_ordered CHECK ((window_start_date <= window_end_date)),
    CONSTRAINT market_trends_priority_sector_check CHECK ((priority_sector = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text, 'Other'::text]))),
    CONSTRAINT market_trends_recommended_attention_level_check CHECK ((recommended_attention_level = ANY (ARRAY['watch'::text, 'investigate'::text, 'prioritize'::text, 'ignore'::text]))),
    CONSTRAINT market_trends_trend_window_check CHECK ((trend_window = ANY (ARRAY['7d'::text, '30d'::text, '90d'::text])))
);


--
-- Name: mu_demands_mu_demand_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.mu_demands_mu_demand_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: mu_demands_mu_demand_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.mu_demands_mu_demand_id_seq OWNED BY betty_workforce.mu_demands.mu_demand_id;


--
-- Name: org_units; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.org_units (
    org_unit_id uuid DEFAULT gen_random_uuid() NOT NULL,
    parent_org_unit_id uuid,
    org_unit_type text NOT NULL,
    org_unit_code text,
    org_unit_name text NOT NULL,
    market text,
    country_code character(2),
    hierarchy_path text,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT org_units_org_unit_type_check CHECK ((org_unit_type = ANY (ARRAY['market'::text, 'country'::text, 'business_group'::text, 'service_group'::text, 'org_level'::text, 'supervisory_org'::text, 'cost_center'::text, 'other'::text])))
);


--
-- Name: overall_demands_overall_demand_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.overall_demands_overall_demand_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: overall_demands_overall_demand_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.overall_demands_overall_demand_id_seq OWNED BY betty_workforce.overall_demands.overall_demand_id;


--
-- Name: person_availability_signals; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.person_availability_signals (
    person_availability_id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    allocation_status text NOT NULL,
    availability_date date,
    mobility_scope text DEFAULT 'unknown'::text NOT NULL,
    billability_status text DEFAULT 'unknown'::text NOT NULL,
    source_system text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT person_availability_signals_allocation_status_check CHECK ((allocation_status = ANY (ARRAY['available_now'::text, 'available_soon'::text, 'allocated'::text, 'unknown'::text])))
);


--
-- Name: person_skills; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.person_skills (
    person_skill_id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    proficiency_level text,
    proficiency_score numeric(5,2),
    source_snapshot_date date NOT NULL,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    specialisation_status text,
    readiness_scope text DEFAULT 'review'::text NOT NULL,
    readiness_rationale text,
    CONSTRAINT person_skills_readiness_scope_check CHECK ((readiness_scope = ANY (ARRAY['included'::text, 'out_of_scope'::text, 'review'::text])))
);


--
-- Name: proactive_demands_proactive_demand_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.proactive_demands_proactive_demand_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: proactive_demands_proactive_demand_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.proactive_demands_proactive_demand_id_seq OWNED BY betty_workforce.proactive_demands.proactive_demand_id;


--
-- Name: production_capabilities; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.production_capabilities (
    capability_key text NOT NULL,
    display_name text NOT NULL,
    capability_domain text NOT NULL,
    skill_type text NOT NULL,
    strategic_priority integer DEFAULT 50 NOT NULL,
    classification_rule_version text DEFAULT 'skill-readiness-v1'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT production_capabilities_skill_type_check CHECK ((skill_type = ANY (ARRAY['hard'::text, 'soft'::text, 'hybrid'::text])))
);


--
-- Name: production_capability_aliases; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.production_capability_aliases (
    capability_alias_id uuid DEFAULT gen_random_uuid() NOT NULL,
    capability_key text NOT NULL,
    alias_text text NOT NULL,
    alias_type text NOT NULL,
    classification_confidence text NOT NULL,
    classification_rationale text NOT NULL,
    classification_rule_version text DEFAULT 'skill-readiness-v1'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT production_capability_aliases_alias_type_check CHECK ((alias_type = ANY (ARRAY['exact'::text, 'synonym'::text, 'pattern'::text, 'fallback'::text]))),
    CONSTRAINT production_capability_aliases_classification_confidence_check CHECK ((classification_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text])))
);


--
-- Name: proficiency_validations; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.proficiency_validations (
    proficiency_validation_id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    validated_level text NOT NULL,
    validation_method text NOT NULL,
    validation_score integer,
    validated_at date NOT NULL,
    expires_at date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT proficiency_validations_validation_method_check CHECK ((validation_method = ANY (ARRAY['assessment'::text, 'manager_validation'::text, 'certification'::text, 'project_delivery'::text]))),
    CONSTRAINT proficiency_validations_validation_score_check CHECK (((validation_score >= 0) AND (validation_score <= 100)))
);


--
-- Name: raw_workbook_rows; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.raw_workbook_rows (
    raw_row_id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_file_id uuid NOT NULL,
    worksheet_name text NOT NULL,
    row_number integer NOT NULL,
    source_row_payload jsonb NOT NULL,
    row_hash text NOT NULL,
    normalized_target text,
    normalization_status text DEFAULT 'pending'::text NOT NULL,
    normalization_errors jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT raw_workbook_rows_normalization_status_check CHECK ((normalization_status = ANY (ARRAY['pending'::text, 'normalized'::text, 'skipped'::text, 'error'::text])))
);


--
-- Name: readiness_capability_pillar; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.readiness_capability_pillar (
    capability_key text NOT NULL,
    pillar_key text NOT NULL,
    rationale text NOT NULL,
    review_status text DEFAULT 'draft'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT readiness_capability_pillar_review_status_check CHECK ((review_status = ANY (ARRAY['draft'::text, 'reviewed'::text])))
);


--
-- Name: readiness_capability_rule_overrides; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.readiness_capability_rule_overrides (
    override_id integer NOT NULL,
    capability_key text NOT NULL,
    country_code text,
    forced_action text,
    blocked_action text,
    replacement_action text,
    reason text NOT NULL,
    review_status text DEFAULT 'draft'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT readiness_capability_rule_overrides_blocked_action_check CHECK ((blocked_action = ANY (ARRAY['Train'::text, 'Hire'::text, 'Borrow/Rent'::text, 'At risk'::text]))),
    CONSTRAINT readiness_capability_rule_overrides_check CHECK (((forced_action IS NOT NULL) OR ((blocked_action IS NOT NULL) AND (replacement_action IS NOT NULL)))),
    CONSTRAINT readiness_capability_rule_overrides_forced_action_check CHECK ((forced_action = ANY (ARRAY['Train'::text, 'Hire'::text, 'Borrow/Rent'::text, 'At risk'::text]))),
    CONSTRAINT readiness_capability_rule_overrides_replacement_action_check CHECK ((replacement_action = ANY (ARRAY['Train'::text, 'Hire'::text, 'Borrow/Rent'::text, 'At risk'::text]))),
    CONSTRAINT readiness_capability_rule_overrides_review_status_check CHECK ((review_status = ANY (ARRAY['draft'::text, 'reviewed'::text])))
);


--
-- Name: readiness_capability_rule_overrides_override_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.readiness_capability_rule_overrides_override_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: readiness_capability_rule_overrides_override_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.readiness_capability_rule_overrides_override_id_seq OWNED BY betty_workforce.readiness_capability_rule_overrides.override_id;


--
-- Name: readiness_pillars; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.readiness_pillars (
    pillar_key text NOT NULL,
    label text NOT NULL,
    description text NOT NULL,
    sort_order integer NOT NULL
);


--
-- Name: readiness_rule_settings; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.readiness_rule_settings (
    setting_key text NOT NULL,
    setting_value numeric NOT NULL,
    unit text NOT NULL,
    rule_group text NOT NULL,
    description text NOT NULL,
    review_status text DEFAULT 'draft'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT readiness_rule_settings_review_status_check CHECK ((review_status = ANY (ARRAY['draft'::text, 'reviewed'::text])))
);


--
-- Name: readiness_rule_outcomes; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.readiness_rule_outcomes AS
 WITH s AS (
         SELECT max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'at_risk_readiness_max'::text)) AS at_risk_readiness_max,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'at_risk_expert_plus_max'::text)) AS at_risk_expert_plus_max,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'at_risk_demand_growth_pct'::text)) AS at_risk_demand_growth_pct,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'borrow_readiness_max'::text)) AS borrow_readiness_max,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'borrow_demand_min'::text)) AS borrow_demand_min,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'borrow_specialist_max'::text)) AS borrow_specialist_max,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'train_bench_min'::text)) AS train_bench_min,
            max(readiness_rule_settings.setting_value) FILTER (WHERE (readiness_rule_settings.setting_key = 'train_readiness_min'::text)) AS train_readiness_min
           FROM betty_workforce.readiness_rule_settings
        ), cap AS (
         SELECT COALESCE(r.country_code, 'ALL'::text) AS country_code,
            r.capability_key,
            max(r.skill_name) AS capability_name,
            max(r.readiness_score) AS readiness_score,
            max(r.target_readiness_score) AS target_readiness_score,
            max(r.market_demand) AS market_demand,
            max(r.mapped_supply) AS mapped_supply,
            max(r.specialist_supply) AS specialist_supply,
            max(r.learning_support) AS learning_support,
            (COALESCE(sum(r.people_count) FILTER (WHERE (lower(r.proficiency_level) = ANY (ARRAY['expert'::text, 'master'::text]))), (0)::bigint))::integer AS expert_plus,
            (COALESCE(sum(r.people_count) FILTER (WHERE (lower(r.proficiency_level) = ANY (ARRAY['intermediate'::text, 'advanced'::text]))), (0)::bigint))::integer AS bench
           FROM betty_workforce.dashboard_skills_readiness_rollup r
          WHERE (r.capability_key IS NOT NULL)
          GROUP BY COALESCE(r.country_code, 'ALL'::text), r.capability_key
        ), withprior AS (
         SELECT c_1.country_code,
            c_1.capability_key,
            c_1.capability_name,
            c_1.readiness_score,
            c_1.target_readiness_score,
            c_1.market_demand,
            c_1.mapped_supply,
            c_1.specialist_supply,
            c_1.learning_support,
            c_1.expert_plus,
            c_1.bench,
            prior.market_demand AS prior_demand
           FROM (cap c_1
             LEFT JOIN LATERAL ( SELECT sn.market_demand
                   FROM betty_workforce.dashboard_skills_readiness_snapshots sn
                  WHERE ((sn.capability_key = c_1.capability_key) AND (sn.country_code = c_1.country_code) AND (sn.snapshot_date < CURRENT_DATE))
                  ORDER BY sn.snapshot_date DESC
                 LIMIT 1) prior ON (true))
        ), calc AS (
         SELECT w.country_code,
            w.capability_key,
            w.capability_name,
            w.readiness_score,
            w.target_readiness_score,
            w.market_demand,
            w.mapped_supply,
            w.specialist_supply,
            w.learning_support,
            w.expert_plus,
            w.bench,
            w.prior_demand,
                CASE
                    WHEN (w.readiness_score IS NULL) THEN 'Not assessed'::text
                    WHEN (w.readiness_score >= w.target_readiness_score) THEN 'On track'::text
                    WHEN (((w.readiness_score)::numeric < s.at_risk_readiness_max) AND ((w.expert_plus)::numeric <= s.at_risk_expert_plus_max) AND (w.prior_demand > 0) AND ((w.market_demand)::numeric >= ((w.prior_demand)::numeric * ((1)::numeric + (s.at_risk_demand_growth_pct / 100.0))))) THEN 'At risk'::text
                    WHEN (((w.readiness_score)::numeric < s.borrow_readiness_max) AND ((w.market_demand)::numeric >= s.borrow_demand_min) AND ((w.specialist_supply)::numeric <= s.borrow_specialist_max)) THEN 'Borrow/Rent'::text
                    WHEN (((w.bench)::numeric >= s.train_bench_min) OR ((w.readiness_score)::numeric >= s.train_readiness_min)) THEN 'Train'::text
                    ELSE 'Hire'::text
                END AS computed_action,
                CASE
                    WHEN (w.readiness_score IS NULL) THEN 'not_measured'::text
                    WHEN (w.readiness_score >= w.target_readiness_score) THEN 'on_track'::text
                    WHEN (((w.readiness_score)::numeric < s.at_risk_readiness_max) AND ((w.expert_plus)::numeric <= s.at_risk_expert_plus_max) AND (w.prior_demand > 0) AND ((w.market_demand)::numeric >= ((w.prior_demand)::numeric * ((1)::numeric + (s.at_risk_demand_growth_pct / 100.0))))) THEN 'at_risk'::text
                    WHEN (((w.readiness_score)::numeric < s.borrow_readiness_max) AND ((w.market_demand)::numeric >= s.borrow_demand_min) AND ((w.specialist_supply)::numeric <= s.borrow_specialist_max)) THEN 'borrow_rent'::text
                    WHEN ((w.bench)::numeric >= s.train_bench_min) THEN 'train_bench'::text
                    WHEN ((w.readiness_score)::numeric >= s.train_readiness_min) THEN 'train_readiness'::text
                    ELSE 'hire_thin_bench'::text
                END AS computed_rule,
                CASE
                    WHEN (w.readiness_score IS NULL) THEN 'No classified job-posting demand, so readiness is not measured and no rule is applied.'::text
                    WHEN (w.readiness_score >= w.target_readiness_score) THEN (((('Readiness '::text || w.readiness_score) || ' is at or above the target of '::text) || w.target_readiness_score) || '.'::text)
                    WHEN (((w.readiness_score)::numeric < s.at_risk_readiness_max) AND ((w.expert_plus)::numeric <= s.at_risk_expert_plus_max) AND (w.prior_demand > 0) AND ((w.market_demand)::numeric >= ((w.prior_demand)::numeric * ((1)::numeric + (s.at_risk_demand_growth_pct / 100.0))))) THEN (((((((((((('Readiness '::text || w.readiness_score) || ' is below '::text) || (s.at_risk_readiness_max)::integer) || ', only '::text) || w.expert_plus) || ' Expert or Master people (limit '::text) || (s.at_risk_expert_plus_max)::integer) || '), and postings rose from '::text) || w.prior_demand) || ' to '::text) || w.market_demand) || '.'::text)
                    WHEN (((w.readiness_score)::numeric < s.borrow_readiness_max) AND ((w.market_demand)::numeric >= s.borrow_demand_min) AND ((w.specialist_supply)::numeric <= s.borrow_specialist_max)) THEN (((((((((('Readiness '::text || w.readiness_score) || ' is below '::text) || (s.borrow_readiness_max)::integer) || ' against '::text) || w.market_demand) || ' postings, with only '::text) || w.specialist_supply) || ' Advanced-or-above people (limit '::text) || (s.borrow_specialist_max)::integer) || ').'::text)
                    WHEN ((w.bench)::numeric >= s.train_bench_min) THEN (((w.bench || ' people at Intermediate or Advanced is a bench of at least '::text) || (s.train_bench_min)::integer) || ' to build from.'::text)
                    WHEN ((w.readiness_score)::numeric >= s.train_readiness_min) THEN (((((('Readiness '::text || w.readiness_score) || ' is at least '::text) || (s.train_readiness_min)::integer) || ', close enough to build despite a thin bench of '::text) || w.bench) || '.'::text)
                    ELSE (((((('Readiness '::text || w.readiness_score) || ' with only '::text) || w.bench) || ' people at Intermediate or Advanced (build needs '::text) || (s.train_bench_min)::integer) || '): hire.'::text)
                END AS computed_reason
           FROM (withprior w
             CROSS JOIN s)
        )
 SELECT c.country_code,
    c.capability_key,
    c.capability_name,
    COALESCE(m.pillar_key, 'unassigned'::text) AS pillar_key,
    c.readiness_score,
    c.target_readiness_score,
    c.market_demand,
    c.mapped_supply,
    c.specialist_supply,
    c.expert_plus,
    c.bench,
    c.prior_demand,
        CASE
            WHEN (o.forced_action IS NOT NULL) THEN o.forced_action
            WHEN ((o.blocked_action IS NOT NULL) AND (o.blocked_action = c.computed_action)) THEN o.replacement_action
            ELSE c.computed_action
        END AS action,
        CASE
            WHEN (o.forced_action IS NOT NULL) THEN 'override'::text
            WHEN ((o.blocked_action IS NOT NULL) AND (o.blocked_action = c.computed_action)) THEN 'override'::text
            ELSE c.computed_rule
        END AS rule_key,
        CASE
            WHEN (o.forced_action IS NOT NULL) THEN ('Override: '::text || o.reason)
            WHEN ((o.blocked_action IS NOT NULL) AND (o.blocked_action = c.computed_action)) THEN (((((('Override: '::text || o.reason) || ' (rule result was '::text) || c.computed_action) || ': '::text) || c.computed_reason) || ')'::text)
            ELSE c.computed_reason
        END AS reason,
    ((o.override_id IS NOT NULL) AND ((o.forced_action IS NOT NULL) OR (o.blocked_action = c.computed_action))) AS override_applied,
    ((COALESCE(m.review_status, 'draft'::text) = 'draft'::text) OR (EXISTS ( SELECT 1
           FROM betty_workforce.readiness_rule_settings
          WHERE (readiness_rule_settings.review_status = 'draft'::text))) OR (COALESCE(o.review_status, 'reviewed'::text) = 'draft'::text)) AS is_draft
   FROM ((calc c
     LEFT JOIN betty_workforce.readiness_capability_pillar m USING (capability_key))
     LEFT JOIN LATERAL ( SELECT ov.override_id,
            ov.capability_key,
            ov.country_code,
            ov.forced_action,
            ov.blocked_action,
            ov.replacement_action,
            ov.reason,
            ov.review_status,
            ov.updated_at
           FROM betty_workforce.readiness_capability_rule_overrides ov
          WHERE ((ov.capability_key = c.capability_key) AND ((ov.country_code IS NULL) OR (ov.country_code = c.country_code)))
          ORDER BY
                CASE
                    WHEN (ov.country_code = c.country_code) THEN 0
                    ELSE 1
                END
         LIMIT 1) o ON (true));


--
-- Name: reference_datasets; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.reference_datasets (
    id bigint NOT NULL,
    country_code text NOT NULL,
    sector text DEFAULT 'all'::text NOT NULL,
    dataset_key text NOT NULL,
    version integer NOT NULL,
    payload jsonb NOT NULL,
    is_estimate boolean DEFAULT false NOT NULL,
    source_note text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text DEFAULT 'migration:071'::text NOT NULL,
    CONSTRAINT reference_datasets_country_code_check CHECK ((country_code ~ '^[A-Z]{2,3}$'::text)),
    CONSTRAINT reference_datasets_dataset_key_check CHECK ((dataset_key ~ '^(m[1-8]|u)\.[a-z0-9-]+$'::text)),
    CONSTRAINT reference_datasets_version_check CHECK ((version > 0))
);


--
-- Name: reference_datasets_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.reference_datasets_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: reference_datasets_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.reference_datasets_id_seq OWNED BY betty_workforce.reference_datasets.id;


--
-- Name: role_capability_targets; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.role_capability_targets (
    role_capability_target_id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code text,
    role_family text NOT NULL,
    career_level text,
    capability_key text NOT NULL,
    target_readiness_score integer NOT NULL,
    minimum_specialist_supply integer DEFAULT 0 NOT NULL,
    business_criticality integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT role_capability_targets_business_criticality_check CHECK (((business_criticality >= 1) AND (business_criticality <= 5))),
    CONSTRAINT role_capability_targets_target_readiness_score_check CHECK (((target_readiness_score >= 0) AND (target_readiness_score <= 100)))
);


--
-- Name: role_family_mapping_snapshot; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.role_family_mapping_snapshot (
    snapshot_date date NOT NULL,
    country_code text NOT NULL,
    mapped_role_family_count integer NOT NULL,
    captured_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT role_family_mapping_snapshot_mapped_role_family_count_check CHECK ((mapped_role_family_count >= 0))
);


--
-- Name: role_skill_role_skill_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.role_skill_role_skill_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: role_skill_role_skill_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.role_skill_role_skill_id_seq OWNED BY betty_workforce.role_skill.role_skill_id;


--
-- Name: scoped_workforce_people; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.scoped_workforce_people AS
 SELECT p.person_id,
    p.enterprise_id,
    p.employee_number,
    p.people_key,
    p.worker_type,
    p.display_name,
    p.email,
    p.country_code,
    p.market,
    p.org_unit_id,
    p.supervisor_enterprise_id,
    p.job_title,
    p.role_family,
    p.career_level,
    p.management_level,
    p.employment_status,
    p.hire_date,
    p.termination_date,
    p.source_snapshot_date,
    p.source_file_id,
    p.source_row_id,
    p.source_row_payload,
    p.created_at,
    p.updated_at,
    csr.country_name,
    csr.default_scope_mode,
    csr.scope_basis,
    csr.source_precedence,
        CASE
            WHEN (csr.country_code IS NULL) THEN false
            WHEN (csr.default_scope_mode = 'country_headcount'::text) THEN true
            WHEN ((csr.default_scope_mode = 'supervisory_org_subset'::text) AND (lower(concat_ws(' '::text, ou.org_unit_name, ou.hierarchy_path, p.market, (p.source_row_payload ->> 'Supervisory Organization'::text), (p.source_row_payload ->> 'Supervisory Organization Level 1'::text), (p.source_row_payload ->> 'Supervisory Organization Level 2'::text), (p.source_row_payload ->> 'Supervisory Organization Level 3'::text), (p.source_row_payload ->> 'Org Unit Level 1'::text), (p.source_row_payload ->> 'Org Unit Level 2'::text), (p.source_row_payload ->> 'Org Unit Level 3'::text))) ~ csr.supervisory_org_match_regex)) THEN true
            ELSE false
        END AS in_default_country_scope,
        CASE
            WHEN (csr.country_code IS NULL) THEN 'No country scope rule configured'::text
            WHEN (csr.default_scope_mode = 'country_headcount'::text) THEN csr.scope_basis
            WHEN (csr.default_scope_mode = 'supervisory_org_subset'::text) THEN csr.scope_basis
            ELSE 'Unknown scope basis'::text
        END AS default_scope_explanation
   FROM ((betty_workforce.people p
     LEFT JOIN betty_workforce.org_units ou ON ((ou.org_unit_id = p.org_unit_id)))
     LEFT JOIN betty_workforce.country_scope_rules csr ON ((csr.country_code = p.country_code)));


--
-- Name: sector_classifications; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.sector_classifications (
    sector_classification_id uuid DEFAULT gen_random_uuid() NOT NULL,
    market_company_id uuid,
    job_posting_id uuid,
    priority_sector text NOT NULL,
    secondary_sector text,
    sector_source_signal text NOT NULL,
    sector_confidence text DEFAULT 'medium'::text NOT NULL,
    sector_reasoning text NOT NULL,
    ambiguous_sector_flag boolean DEFAULT false NOT NULL,
    human_review_required boolean DEFAULT true NOT NULL,
    review_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sector_classification_has_target CHECK (((market_company_id IS NOT NULL) OR (job_posting_id IS NOT NULL))),
    CONSTRAINT sector_classifications_priority_sector_check CHECK ((priority_sector = ANY (ARRAY['Health & Public Service'::text, 'MNC Clients'::text, 'Banking-Insurance-GLC'::text]))),
    CONSTRAINT sector_classifications_sector_confidence_check CHECK ((sector_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT sector_classifications_sector_source_signal_check CHECK ((sector_source_signal = ANY (ARRAY['company industry'::text, 'job content'::text, 'employer name'::text, 'keywords'::text, 'human input'::text, 'other'::text])))
);


--
-- Name: skill_evidence_signals; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.skill_evidence_signals (
    skill_evidence_id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    evidence_type text NOT NULL,
    evidence_source text NOT NULL,
    evidence_date date,
    confidence_score integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT skill_evidence_signals_confidence_score_check CHECK (((confidence_score >= 0) AND (confidence_score <= 100))),
    CONSTRAINT skill_evidence_signals_evidence_type_check CHECK ((evidence_type = ANY (ARRAY['project'::text, 'certification'::text, 'assessment'::text, 'manager_validation'::text, 'self_report'::text, 'learning'::text])))
);


--
-- Name: skills; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.skills (
    skill_id uuid DEFAULT gen_random_uuid() NOT NULL,
    skill_name text NOT NULL,
    skill_family text,
    skill_cluster text,
    taxonomy_version text,
    source_file_id uuid,
    source_row_id uuid,
    source_row_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: supply_pipeline; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.supply_pipeline (
    supply_pipeline_id bigint NOT NULL,
    role_id text NOT NULL,
    stage text NOT NULL,
    channel text,
    candidate_count integer DEFAULT 1 NOT NULL,
    source_columns jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT supply_pipeline_candidate_count_check CHECK ((candidate_count >= 0))
);


--
-- Name: supply_pipeline_supply_pipeline_id_seq; Type: SEQUENCE; Schema: betty_workforce; Owner: -
--

CREATE SEQUENCE betty_workforce.supply_pipeline_supply_pipeline_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: supply_pipeline_supply_pipeline_id_seq; Type: SEQUENCE OWNED BY; Schema: betty_workforce; Owner: -
--

ALTER SEQUENCE betty_workforce.supply_pipeline_supply_pipeline_id_seq OWNED BY betty_workforce.supply_pipeline.supply_pipeline_id;


--
-- Name: workforce_industry_clusters; Type: VIEW; Schema: betty_workforce; Owner: -
--

CREATE VIEW betty_workforce.workforce_industry_clusters AS
 SELECT p.person_id,
    p.worker_type,
    p.country_code,
    COALESCE(NULLIF(btrim((p.source_row_payload ->> 'Industry Level 1'::text)), ''::text), 'Not provided'::text) AS raw_industry_level_1,
    COALESCE(NULLIF(btrim((p.source_row_payload ->> 'Industry'::text)), ''::text), 'Not provided'::text) AS raw_industry,
    COALESCE(m.leadership_cluster, 'Unmapped'::text) AS leadership_cluster,
    COALESCE(m.mapping_confidence, 'low'::text) AS mapping_confidence,
    COALESCE(m.mapping_rationale, 'No approved mapping rule matched; route for human review.'::text) AS mapping_rationale,
    COALESCE((m.review_status <> 'approved'::text), true) AS requires_human_review,
    COALESCE(m.source_trace, 'people.source_row_payload.Industry Level 1 / Industry'::text) AS source_trace
   FROM (betty_workforce.scoped_workforce_people p
     LEFT JOIN LATERAL ( SELECT m_1.industry_cluster_mapping_id,
            m_1.raw_industry_level_1_pattern,
            m_1.raw_industry_pattern,
            m_1.leadership_cluster,
            m_1.mapping_confidence,
            m_1.mapping_rationale,
            m_1.review_status,
            m_1.source_trace,
            m_1.mapping_priority,
            m_1.created_at,
            m_1.updated_at
           FROM betty_workforce.industry_cluster_mappings m_1
          WHERE ((lower(COALESCE(NULLIF(btrim((p.source_row_payload ->> 'Industry Level 1'::text)), ''::text), ''::text)) ~~ lower(COALESCE(m_1.raw_industry_level_1_pattern, '%'::text))) AND (lower(COALESCE(NULLIF(btrim((p.source_row_payload ->> 'Industry'::text)), ''::text), ''::text)) ~~ lower(COALESCE(m_1.raw_industry_pattern, '%'::text))))
          ORDER BY m_1.mapping_priority, m_1.industry_cluster_mapping_id
         LIMIT 1) m ON (true))
  WHERE (p.in_default_country_scope IS TRUE);


--
-- Name: world_tomorrow_requirement_sets; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.world_tomorrow_requirement_sets (
    requirement_set_id uuid DEFAULT gen_random_uuid() NOT NULL,
    requirement_set_name text NOT NULL,
    source_type text NOT NULL,
    country_scope text DEFAULT 'SG'::text NOT NULL,
    industry_group text,
    business_group text,
    account_name text,
    role_family text,
    time_horizon text NOT NULL,
    methodology_status text DEFAULT 'tbc'::text NOT NULL,
    owner_name text,
    version_label text DEFAULT 'v1'::text NOT NULL,
    source_asset_id uuid,
    source_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT world_requirement_source_type_check CHECK ((source_type = ANY (ARRAY['future_requirement'::text, 'account_plan'::text, 'strategy_paper'::text, 'market_signal'::text, 'human_input'::text])))
);


--
-- Name: world_tomorrow_skill_requirements; Type: TABLE; Schema: betty_workforce; Owner: -
--

CREATE TABLE betty_workforce.world_tomorrow_skill_requirements (
    skill_requirement_id uuid DEFAULT gen_random_uuid() NOT NULL,
    requirement_set_id uuid NOT NULL,
    skill_id uuid,
    skill_name text NOT NULL,
    target_proficiency_level text,
    target_headcount numeric,
    priority_level text DEFAULT 'important'::text NOT NULL,
    requirement_confidence text DEFAULT 'medium'::text NOT NULL,
    current_skills_comparison_key text,
    assumption_status text DEFAULT 'tbc'::text NOT NULL,
    evidence_summary text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: atp_hc_fact id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.atp_hc_fact ALTER COLUMN id SET DEFAULT nextval('betty_workforce.atp_hc_fact_id_seq'::regclass);


--
-- Name: m1_attrition_retention_fact id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_attrition_retention_fact ALTER COLUMN id SET DEFAULT nextval('betty_workforce.m1_attrition_retention_fact_id_seq'::regclass);


--
-- Name: m1_oaob_campus_yield id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_campus_yield ALTER COLUMN id SET DEFAULT nextval('betty_workforce.m1_oaob_campus_yield_id_seq'::regclass);


--
-- Name: m1_oaob_cost_per_hire id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_cost_per_hire ALTER COLUMN id SET DEFAULT nextval('betty_workforce.m1_oaob_cost_per_hire_id_seq'::regclass);


--
-- Name: m1_oaob_hiring_fact id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_hiring_fact ALTER COLUMN id SET DEFAULT nextval('betty_workforce.m1_oaob_hiring_fact_id_seq'::regclass);


--
-- Name: m1_oaob_market_competitive_offer id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_market_competitive_offer ALTER COLUMN id SET DEFAULT nextval('betty_workforce.m1_oaob_market_competitive_offer_id_seq'::regclass);


--
-- Name: mu_demands mu_demand_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.mu_demands ALTER COLUMN mu_demand_id SET DEFAULT nextval('betty_workforce.mu_demands_mu_demand_id_seq'::regclass);


--
-- Name: overall_demands overall_demand_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.overall_demands ALTER COLUMN overall_demand_id SET DEFAULT nextval('betty_workforce.overall_demands_overall_demand_id_seq'::regclass);


--
-- Name: proactive_demands proactive_demand_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proactive_demands ALTER COLUMN proactive_demand_id SET DEFAULT nextval('betty_workforce.proactive_demands_proactive_demand_id_seq'::regclass);


--
-- Name: readiness_capability_rule_overrides override_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_capability_rule_overrides ALTER COLUMN override_id SET DEFAULT nextval('betty_workforce.readiness_capability_rule_overrides_override_id_seq'::regclass);


--
-- Name: reference_datasets id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.reference_datasets ALTER COLUMN id SET DEFAULT nextval('betty_workforce.reference_datasets_id_seq'::regclass);


--
-- Name: role_skill role_skill_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_skill ALTER COLUMN role_skill_id SET DEFAULT nextval('betty_workforce.role_skill_role_skill_id_seq'::regclass);


--
-- Name: supply_pipeline supply_pipeline_id; Type: DEFAULT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.supply_pipeline ALTER COLUMN supply_pipeline_id SET DEFAULT nextval('betty_workforce.supply_pipeline_supply_pipeline_id_seq'::regclass);


--
-- Name: action_planning_scenarios action_planning_scenarios_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.action_planning_scenarios
    ADD CONSTRAINT action_planning_scenarios_pkey PRIMARY KEY (action_planning_scenario_id);


--
-- Name: ai_insights ai_insights_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.ai_insights
    ADD CONSTRAINT ai_insights_pkey PRIMARY KEY (ai_insight_id);


--
-- Name: atp_hc_fact atp_hc_fact_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.atp_hc_fact
    ADD CONSTRAINT atp_hc_fact_pkey PRIMARY KEY (id);


--
-- Name: capabilities capabilities_capability_name_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.capabilities
    ADD CONSTRAINT capabilities_capability_name_key UNIQUE (capability_name);


--
-- Name: capabilities capabilities_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.capabilities
    ADD CONSTRAINT capabilities_pkey PRIMARY KEY (capability_id);


--
-- Name: capability_intervention_feasibility capability_intervention_feasibility_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.capability_intervention_feasibility
    ADD CONSTRAINT capability_intervention_feasibility_pkey PRIMARY KEY (capability_key);


--
-- Name: client_cluster client_cluster_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.client_cluster
    ADD CONSTRAINT client_cluster_pkey PRIMARY KEY (cluster);


--
-- Name: contingent_assignments contingent_assignments_assignment_id_snapshot_date_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.contingent_assignments
    ADD CONSTRAINT contingent_assignments_assignment_id_snapshot_date_key UNIQUE (assignment_id, snapshot_date);


--
-- Name: contingent_assignments contingent_assignments_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.contingent_assignments
    ADD CONSTRAINT contingent_assignments_pkey PRIMARY KEY (contingent_assignment_id);


--
-- Name: country_scope_rules country_scope_rules_country_code_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.country_scope_rules
    ADD CONSTRAINT country_scope_rules_country_code_key UNIQUE (country_code);


--
-- Name: country_scope_rules country_scope_rules_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.country_scope_rules
    ADD CONSTRAINT country_scope_rules_pkey PRIMARY KEY (country_scope_rule_id);


--
-- Name: course_capability_mappings course_capability_mappings_course_id_capability_id_source_e_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.course_capability_mappings
    ADD CONSTRAINT course_capability_mappings_course_id_capability_id_source_e_key UNIQUE (course_id, capability_id, source_evidence_text);


--
-- Name: course_capability_mappings course_capability_mappings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.course_capability_mappings
    ADD CONSTRAINT course_capability_mappings_pkey PRIMARY KEY (course_capability_mapping_id);


--
-- Name: courses courses_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.courses
    ADD CONSTRAINT courses_pkey PRIMARY KEY (course_id);


--
-- Name: dashboard_country_count_rollup dashboard_country_count_rollup_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_country_count_rollup
    ADD CONSTRAINT dashboard_country_count_rollup_pkey PRIMARY KEY (country_code);


--
-- Name: dashboard_headcount_derived_insight_rollup dashboard_headcount_derived_insight_rollup_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_headcount_derived_insight_rollup
    ADD CONSTRAINT dashboard_headcount_derived_insight_rollup_pkey PRIMARY KEY (country_key, row_order);


--
-- Name: dashboard_market_source_rollup dashboard_market_source_rollup_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_market_source_rollup
    ADD CONSTRAINT dashboard_market_source_rollup_pkey PRIMARY KEY (market_source_id);


--
-- Name: dashboard_person_capability_rollup dashboard_person_capability_rollup_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_person_capability_rollup
    ADD CONSTRAINT dashboard_person_capability_rollup_pkey PRIMARY KEY (country_code, person_id, capability_key);


--
-- Name: dashboard_profiles dashboard_profiles_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_profiles
    ADD CONSTRAINT dashboard_profiles_pkey PRIMARY KEY (dashboard_profile_id);


--
-- Name: dashboard_skills_readiness_snapshots dashboard_skills_readiness_sn_snapshot_date_country_code_ca_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_skills_readiness_snapshots
    ADD CONSTRAINT dashboard_skills_readiness_sn_snapshot_date_country_code_ca_key UNIQUE (snapshot_date, country_code, capability_key);


--
-- Name: dashboard_skills_readiness_snapshots dashboard_skills_readiness_snapshots_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_skills_readiness_snapshots
    ADD CONSTRAINT dashboard_skills_readiness_snapshots_pkey PRIMARY KEY (snapshot_id);


--
-- Name: dashboard_workforce_scope_rollup dashboard_workforce_scope_rollup_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_workforce_scope_rollup
    ADD CONSTRAINT dashboard_workforce_scope_rollup_pkey PRIMARY KEY (country_code);


--
-- Name: data_quality_checks data_quality_checks_check_name_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_checks
    ADD CONSTRAINT data_quality_checks_check_name_key UNIQUE (check_name);


--
-- Name: data_quality_checks data_quality_checks_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_checks
    ADD CONSTRAINT data_quality_checks_pkey PRIMARY KEY (data_quality_check_id);


--
-- Name: data_quality_findings data_quality_findings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_findings
    ADD CONSTRAINT data_quality_findings_pkey PRIMARY KEY (data_quality_finding_id);


--
-- Name: data_room_assets data_room_assets_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_room_assets
    ADD CONSTRAINT data_room_assets_pkey PRIMARY KEY (data_room_asset_id);


--
-- Name: demand_roles demand_roles_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_pkey PRIMARY KEY (role_id);


--
-- Name: external_posting_role_family_mappings external_posting_role_family_mappings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.external_posting_role_family_mappings
    ADD CONSTRAINT external_posting_role_family_mappings_pkey PRIMARY KEY (job_posting_id);


--
-- Name: fy27_business_line_strategy fy27_business_line_strategy_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.fy27_business_line_strategy
    ADD CONSTRAINT fy27_business_line_strategy_pkey PRIMARY KEY (country_scope, business_line_code);


--
-- Name: headcount_workbook_diagnostics headcount_workbook_diagnostics_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.headcount_workbook_diagnostics
    ADD CONSTRAINT headcount_workbook_diagnostics_pkey PRIMARY KEY (source_file_id, scope);


--
-- Name: human_reviews human_reviews_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.human_reviews
    ADD CONSTRAINT human_reviews_pkey PRIMARY KEY (human_review_id);


--
-- Name: industry_cluster_mappings industry_cluster_mappings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.industry_cluster_mappings
    ADD CONSTRAINT industry_cluster_mappings_pkey PRIMARY KEY (industry_cluster_mapping_id);


--
-- Name: insight_cards insight_cards_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.insight_cards
    ADD CONSTRAINT insight_cards_pkey PRIMARY KEY (insight_card_id);


--
-- Name: insight_provenance_links insight_provenance_links_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.insight_provenance_links
    ADD CONSTRAINT insight_provenance_links_pkey PRIMARY KEY (insight_provenance_link_id);


--
-- Name: job_posting_skills job_posting_skills_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_posting_skills
    ADD CONSTRAINT job_posting_skills_pkey PRIMARY KEY (job_posting_skill_id);


--
-- Name: job_postings job_postings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_postings
    ADD CONSTRAINT job_postings_pkey PRIMARY KEY (job_posting_id);


--
-- Name: learning_enrolments learning_enrolments_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_pkey PRIMARY KEY (enrolment_id);


--
-- Name: learning_sessions learning_sessions_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_sessions
    ADD CONSTRAINT learning_sessions_pkey PRIMARY KEY (session_id);


--
-- Name: m1_attrition_retention_fact m1_attrition_retention_fact_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_attrition_retention_fact
    ADD CONSTRAINT m1_attrition_retention_fact_pkey PRIMARY KEY (id);


--
-- Name: m1_oaob_campus_yield m1_oaob_campus_yield_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_campus_yield
    ADD CONSTRAINT m1_oaob_campus_yield_pkey PRIMARY KEY (id);


--
-- Name: m1_oaob_cost_per_hire m1_oaob_cost_per_hire_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_cost_per_hire
    ADD CONSTRAINT m1_oaob_cost_per_hire_pkey PRIMARY KEY (id);


--
-- Name: m1_oaob_hiring_fact m1_oaob_hiring_fact_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_hiring_fact
    ADD CONSTRAINT m1_oaob_hiring_fact_pkey PRIMARY KEY (id);


--
-- Name: m1_oaob_market_competitive_offer m1_oaob_market_competitive_offer_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_market_competitive_offer
    ADD CONSTRAINT m1_oaob_market_competitive_offer_pkey PRIMARY KEY (id);


--
-- Name: m4_competitor_watch m4_competitor_watch_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_competitor_watch
    ADD CONSTRAINT m4_competitor_watch_pkey PRIMARY KEY (m4_competitor_watch_id);


--
-- Name: m4_country_metrics m4_country_metrics_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_country_metrics
    ADD CONSTRAINT m4_country_metrics_pkey PRIMARY KEY (m4_country_metric_id);


--
-- Name: m4_glassdoor_reviews m4_glassdoor_reviews_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_glassdoor_reviews
    ADD CONSTRAINT m4_glassdoor_reviews_pkey PRIMARY KEY (m4_glassdoor_review_id);


--
-- Name: m4_market_ingestion_batches m4_market_ingestion_batches_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_market_ingestion_batches
    ADD CONSTRAINT m4_market_ingestion_batches_pkey PRIMARY KEY (m4_batch_id);


--
-- Name: m4_ranked_signals m4_ranked_signals_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_ranked_signals
    ADD CONSTRAINT m4_ranked_signals_pkey PRIMARY KEY (m4_ranked_signal_id);


--
-- Name: m4_sentiment_signals m4_sentiment_signals_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_sentiment_signals
    ADD CONSTRAINT m4_sentiment_signals_pkey PRIMARY KEY (m4_sentiment_signal_id);


--
-- Name: m4_talent_flow m4_talent_flow_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_talent_flow
    ADD CONSTRAINT m4_talent_flow_pkey PRIMARY KEY (m4_talent_flow_id);


--
-- Name: m4_tension_scores m4_tension_scores_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_tension_scores
    ADD CONSTRAINT m4_tension_scores_pkey PRIMARY KEY (m4_tension_score_id);


--
-- Name: m4_workforce_locations m4_workforce_locations_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_workforce_locations
    ADD CONSTRAINT m4_workforce_locations_pkey PRIMARY KEY (m4_workforce_location_id);


--
-- Name: m4_workforce_trend m4_workforce_trend_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_workforce_trend
    ADD CONSTRAINT m4_workforce_trend_pkey PRIMARY KEY (m4_workforce_trend_id);


--
-- Name: market_companies market_companies_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.market_companies
    ADD CONSTRAINT market_companies_pkey PRIMARY KEY (market_company_id);


--
-- Name: market_sources market_sources_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.market_sources
    ADD CONSTRAINT market_sources_pkey PRIMARY KEY (market_source_id);


--
-- Name: market_trends market_trends_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.market_trends
    ADD CONSTRAINT market_trends_pkey PRIMARY KEY (market_trend_id);


--
-- Name: mu_demands mu_demands_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.mu_demands
    ADD CONSTRAINT mu_demands_pkey PRIMARY KEY (mu_demand_id);


--
-- Name: org_units org_units_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.org_units
    ADD CONSTRAINT org_units_pkey PRIMARY KEY (org_unit_id);


--
-- Name: overall_demands overall_demands_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.overall_demands
    ADD CONSTRAINT overall_demands_pkey PRIMARY KEY (overall_demand_id);


--
-- Name: people people_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (person_id);


--
-- Name: person_availability_signals person_availability_signals_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_availability_signals
    ADD CONSTRAINT person_availability_signals_pkey PRIMARY KEY (person_availability_id);


--
-- Name: person_skills person_skills_person_id_skill_id_source_snapshot_date_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_person_id_skill_id_source_snapshot_date_key UNIQUE (person_id, skill_id, source_snapshot_date);


--
-- Name: person_skills person_skills_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_pkey PRIMARY KEY (person_skill_id);


--
-- Name: proactive_demands proactive_demands_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proactive_demands
    ADD CONSTRAINT proactive_demands_pkey PRIMARY KEY (proactive_demand_id);


--
-- Name: production_capabilities production_capabilities_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.production_capabilities
    ADD CONSTRAINT production_capabilities_pkey PRIMARY KEY (capability_key);


--
-- Name: production_capability_aliases production_capability_aliases_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.production_capability_aliases
    ADD CONSTRAINT production_capability_aliases_pkey PRIMARY KEY (capability_alias_id);


--
-- Name: proficiency_validations proficiency_validations_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proficiency_validations
    ADD CONSTRAINT proficiency_validations_pkey PRIMARY KEY (proficiency_validation_id);


--
-- Name: raw_workbook_rows raw_workbook_rows_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.raw_workbook_rows
    ADD CONSTRAINT raw_workbook_rows_pkey PRIMARY KEY (raw_row_id);


--
-- Name: raw_workbook_rows raw_workbook_rows_source_file_id_worksheet_name_row_number_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.raw_workbook_rows
    ADD CONSTRAINT raw_workbook_rows_source_file_id_worksheet_name_row_number_key UNIQUE (source_file_id, worksheet_name, row_number);


--
-- Name: readiness_capability_pillar readiness_capability_pillar_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_capability_pillar
    ADD CONSTRAINT readiness_capability_pillar_pkey PRIMARY KEY (capability_key);


--
-- Name: readiness_capability_rule_overrides readiness_capability_rule_overrides_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_capability_rule_overrides
    ADD CONSTRAINT readiness_capability_rule_overrides_pkey PRIMARY KEY (override_id);


--
-- Name: readiness_pillars readiness_pillars_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_pillars
    ADD CONSTRAINT readiness_pillars_pkey PRIMARY KEY (pillar_key);


--
-- Name: readiness_rule_settings readiness_rule_settings_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_rule_settings
    ADD CONSTRAINT readiness_rule_settings_pkey PRIMARY KEY (setting_key);


--
-- Name: ref_fulfillment_channel ref_fulfillment_channel_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.ref_fulfillment_channel
    ADD CONSTRAINT ref_fulfillment_channel_pkey PRIMARY KEY (channel);


--
-- Name: ref_supply_status ref_supply_status_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.ref_supply_status
    ADD CONSTRAINT ref_supply_status_pkey PRIMARY KEY (status);


--
-- Name: reference_datasets reference_datasets_country_code_sector_dataset_key_version_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.reference_datasets
    ADD CONSTRAINT reference_datasets_country_code_sector_dataset_key_version_key UNIQUE (country_code, sector, dataset_key, version);


--
-- Name: reference_datasets reference_datasets_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.reference_datasets
    ADD CONSTRAINT reference_datasets_pkey PRIMARY KEY (id);


--
-- Name: role_capability_targets role_capability_targets_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_capability_targets
    ADD CONSTRAINT role_capability_targets_pkey PRIMARY KEY (role_capability_target_id);


--
-- Name: role_family_aliases role_family_aliases_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_family_aliases
    ADD CONSTRAINT role_family_aliases_pkey PRIMARY KEY (role_family_alias_id);


--
-- Name: role_family_mapping_snapshot role_family_mapping_snapshot_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_family_mapping_snapshot
    ADD CONSTRAINT role_family_mapping_snapshot_pkey PRIMARY KEY (snapshot_date, country_code);


--
-- Name: role_family_taxonomy role_family_taxonomy_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_family_taxonomy
    ADD CONSTRAINT role_family_taxonomy_pkey PRIMARY KEY (canonical_role_family_key);


--
-- Name: role_skill role_skill_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_skill
    ADD CONSTRAINT role_skill_pkey PRIMARY KEY (role_skill_id);


--
-- Name: role_skill role_skill_role_id_skill_normalized_skill_rank_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_skill
    ADD CONSTRAINT role_skill_role_id_skill_normalized_skill_rank_key UNIQUE (role_id, skill_normalized, skill_rank);


--
-- Name: sector_classifications sector_classifications_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.sector_classifications
    ADD CONSTRAINT sector_classifications_pkey PRIMARY KEY (sector_classification_id);


--
-- Name: skill_evidence_signals skill_evidence_signals_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skill_evidence_signals
    ADD CONSTRAINT skill_evidence_signals_pkey PRIMARY KEY (skill_evidence_id);


--
-- Name: skills skills_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skills
    ADD CONSTRAINT skills_pkey PRIMARY KEY (skill_id);


--
-- Name: source_files source_files_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.source_files
    ADD CONSTRAINT source_files_pkey PRIMARY KEY (source_file_id);


--
-- Name: source_files source_files_source_family_check; Type: CHECK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE betty_workforce.source_files
    ADD CONSTRAINT source_files_source_family_check CHECK ((source_family = ANY (ARRAY['employee_headcount'::text, 'contingent_workforce'::text, 'skills_specialisations'::text, 'learning_activity'::text, 'ddss_demand'::text, 'atp_hc_fact'::text, 'm1_oaob_attrition'::text, 'people_key_crosswalk'::text, 'intake'::text]))) NOT VALID;


--
-- Name: source_files source_files_source_file_name_key; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.source_files
    ADD CONSTRAINT source_files_source_file_name_key UNIQUE (source_file_name);


--
-- Name: supply_pipeline supply_pipeline_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.supply_pipeline
    ADD CONSTRAINT supply_pipeline_pkey PRIMARY KEY (supply_pipeline_id);


--
-- Name: workforce_roster_coverage workforce_roster_coverage_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.workforce_roster_coverage
    ADD CONSTRAINT workforce_roster_coverage_pkey PRIMARY KEY (source_file_id, country_code);


--
-- Name: world_tomorrow_requirement_sets world_tomorrow_requirement_sets_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.world_tomorrow_requirement_sets
    ADD CONSTRAINT world_tomorrow_requirement_sets_pkey PRIMARY KEY (requirement_set_id);


--
-- Name: world_tomorrow_skill_requirements world_tomorrow_skill_requirements_pkey; Type: CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.world_tomorrow_skill_requirements
    ADD CONSTRAINT world_tomorrow_skill_requirements_pkey PRIMARY KEY (skill_requirement_id);


--
-- Name: atp_hc_fact_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX atp_hc_fact_country_idx ON betty_workforce.atp_hc_fact USING btree (country);


--
-- Name: atp_hc_fact_country_metric_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX atp_hc_fact_country_metric_idx ON betty_workforce.atp_hc_fact USING btree (country, metric_name);


--
-- Name: atp_hc_fact_metric_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX atp_hc_fact_metric_idx ON betty_workforce.atp_hc_fact USING btree (metric_name);


--
-- Name: atp_hc_fact_source_natural_key; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX atp_hc_fact_source_natural_key ON betty_workforce.atp_hc_fact USING btree (source_file_id, country, org_unit_3, management_level, metric_name) NULLS NOT DISTINCT;


--
-- Name: client_cluster_master_client_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX client_cluster_master_client_idx ON betty_workforce.client_cluster USING btree (lower(master_client_name));


--
-- Name: client_cluster_priority_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX client_cluster_priority_idx ON betty_workforce.client_cluster USING btree (priority);


--
-- Name: contingent_assignments_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX contingent_assignments_country_idx ON betty_workforce.contingent_assignments USING btree (country_code);


--
-- Name: contingent_assignments_person_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX contingent_assignments_person_idx ON betty_workforce.contingent_assignments USING btree (person_id) WHERE (person_id IS NOT NULL);


--
-- Name: contingent_assignments_snapshot_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX contingent_assignments_snapshot_idx ON betty_workforce.contingent_assignments USING btree (snapshot_date);


--
-- Name: contingent_assignments_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX contingent_assignments_source_row_id_idx ON betty_workforce.contingent_assignments USING btree (source_row_id);


--
-- Name: courses_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX courses_natural_key_uidx ON betty_workforce.courses USING btree (COALESCE(course_code, ''::text), course_title, COALESCE(provider, ''::text));


--
-- Name: courses_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX courses_source_row_id_idx ON betty_workforce.courses USING btree (source_row_id);


--
-- Name: dashboard_demographic_mix_rollup_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_demographic_mix_rollup_scope_uidx ON betty_workforce.dashboard_demographic_mix_rollup USING btree (COALESCE(country_code, '__all__'::text), mix_type, label);


--
-- Name: dashboard_industry_cluster_rollup_scope_rank_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_industry_cluster_rollup_scope_rank_uidx ON betty_workforce.dashboard_industry_cluster_rollup USING btree (COALESCE(country_code, '__all__'::text), rank_order);


--
-- Name: dashboard_industry_heatmap_column_rollup_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_industry_heatmap_column_rollup_scope_uidx ON betty_workforce.dashboard_industry_heatmap_column_rollup USING btree (COALESCE(country_code, '__all__'::text), raw_label);


--
-- Name: dashboard_industry_heatmap_count_rollup_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_industry_heatmap_count_rollup_scope_uidx ON betty_workforce.dashboard_industry_heatmap_count_rollup USING btree (COALESCE(country_code, '__all__'::text), level_label, industry);


--
-- Name: dashboard_job_title_mapping_rollup_order_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX dashboard_job_title_mapping_rollup_order_idx ON betty_workforce.dashboard_job_title_mapping_rollup USING btree (posting_count DESC, latest_posted_date DESC NULLS LAST, job_title_raw);


--
-- Name: dashboard_job_title_mapping_rollup_title_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_job_title_mapping_rollup_title_uidx ON betty_workforce.dashboard_job_title_mapping_rollup USING btree (job_title_raw, job_title_normalized);


--
-- Name: dashboard_learning_capability_rollup_scope_rank_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_learning_capability_rollup_scope_rank_uidx ON betty_workforce.dashboard_learning_capability_rollup USING btree (COALESCE(country_code, '__all__'::text), rank_order);


--
-- Name: dashboard_market_sector_job_trends_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_market_sector_job_trends_key_uidx ON betty_workforce.dashboard_market_sector_job_trends USING btree (COALESCE((source_country)::text, '__all__'::text), sector, job_title, posted_date);


--
-- Name: dashboard_market_sector_job_trends_lookup_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX dashboard_market_sector_job_trends_lookup_idx ON betty_workforce.dashboard_market_sector_job_trends USING btree (source_country, sector, job_rank, posted_date);


--
-- Name: dashboard_market_source_rollup_country_snapshot_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX dashboard_market_source_rollup_country_snapshot_idx ON betty_workforce.dashboard_market_source_rollup USING btree (source_country, posting_snapshot_date DESC NULLS LAST, latest_posted_date DESC NULLS LAST);


--
-- Name: dashboard_person_capability_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX dashboard_person_capability_country_idx ON betty_workforce.dashboard_person_capability_rollup USING btree (country_code);


--
-- Name: dashboard_profiles_actor_profile_module_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_profiles_actor_profile_module_idx ON betty_workforce.dashboard_profiles USING btree (actor_identifier, profile_name, module_id, schema_version);


--
-- Name: dashboard_profiles_actor_updated_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX dashboard_profiles_actor_updated_idx ON betty_workforce.dashboard_profiles USING btree (actor_identifier, updated_at DESC);


--
-- Name: dashboard_role_family_comparison_rollup_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_role_family_comparison_rollup_key_uidx ON betty_workforce.dashboard_role_family_comparison_rollup USING btree (COALESCE((country_code)::text, '__all__'::text), canonical_role_family_key);


--
-- Name: dashboard_service_line_mix_rollup_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_service_line_mix_rollup_scope_uidx ON betty_workforce.dashboard_service_line_mix_rollup USING btree (COALESCE(country_code, '__all__'::text), service_line);


--
-- Name: dashboard_skills_readiness_rollup_scope_order_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_skills_readiness_rollup_scope_order_uidx ON betty_workforce.dashboard_skills_readiness_rollup USING btree (COALESCE(country_code, '__all__'::text), sort_order);


--
-- Name: dashboard_worker_type_rollup_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX dashboard_worker_type_rollup_scope_uidx ON betty_workforce.dashboard_worker_type_rollup USING btree (COALESCE(country_code, '__all__'::text), worker_type);


--
-- Name: data_quality_findings_raw_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX data_quality_findings_raw_row_id_idx ON betty_workforce.data_quality_findings USING btree (raw_row_id);


--
-- Name: demand_roles_channel_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_channel_idx ON betty_workforce.demand_roles USING btree (fulfillment_channel);


--
-- Name: demand_roles_cluster_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_cluster_idx ON betty_workforce.demand_roles USING btree (cluster);


--
-- Name: demand_roles_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_country_idx ON betty_workforce.demand_roles USING btree (country_code);


--
-- Name: demand_roles_priority_account_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_priority_account_idx ON betty_workforce.demand_roles USING btree (is_priority_account);


--
-- Name: demand_roles_skill_category_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_skill_category_idx ON betty_workforce.demand_roles USING btree (skill_category_group);


--
-- Name: demand_roles_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_source_row_id_idx ON betty_workforce.demand_roles USING btree (source_row_id);


--
-- Name: demand_roles_status_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX demand_roles_status_idx ON betty_workforce.demand_roles USING btree (role_status);


--
-- Name: external_posting_role_family_mappings_canonical_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX external_posting_role_family_mappings_canonical_idx ON betty_workforce.external_posting_role_family_mappings USING btree (canonical_role_family_key, review_status);


--
-- Name: human_reviews_status_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX human_reviews_status_idx ON betty_workforce.human_reviews USING btree (review_status);


--
-- Name: idx_course_capability_mappings_capability; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX idx_course_capability_mappings_capability ON betty_workforce.course_capability_mappings USING btree (capability_id);


--
-- Name: idx_course_capability_mappings_course; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX idx_course_capability_mappings_course ON betty_workforce.course_capability_mappings USING btree (course_id);


--
-- Name: insight_cards_source_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX insight_cards_source_key_uidx ON betty_workforce.insight_cards USING btree (source_key);


--
-- Name: insight_provenance_links_raw_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX insight_provenance_links_raw_row_id_idx ON betty_workforce.insight_provenance_links USING btree (raw_row_id);


--
-- Name: insight_provenance_links_source_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX insight_provenance_links_source_key_uidx ON betty_workforce.insight_provenance_links USING btree (source_key);


--
-- Name: job_posting_skills_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX job_posting_skills_natural_key_uidx ON betty_workforce.job_posting_skills USING btree (job_posting_id, lower(skill_name_normalized), skill_type);


--
-- Name: job_posting_skills_skill_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_posting_skills_skill_idx ON betty_workforce.job_posting_skills USING btree (skill_id);


--
-- Name: job_postings_company_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_company_idx ON betty_workforce.job_postings USING btree (market_company_id);


--
-- Name: job_postings_country_posted_date_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_country_posted_date_idx ON betty_workforce.job_postings USING btree (location_country, job_posted_date DESC);


--
-- Name: job_postings_duplicate_group_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_duplicate_group_idx ON betty_workforce.job_postings USING btree (duplicate_group_id) WHERE (duplicate_group_id IS NOT NULL);


--
-- Name: job_postings_market_recent_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_market_recent_idx ON betty_workforce.job_postings USING btree (job_posted_date DESC, market_company_id, role_family);


--
-- Name: job_postings_market_source_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_market_source_idx ON betty_workforce.job_postings USING btree (market_source_id);


--
-- Name: job_postings_posted_date_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX job_postings_posted_date_idx ON betty_workforce.job_postings USING btree (job_posted_date);


--
-- Name: learning_enrolments_completion_cover_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_enrolments_completion_cover_idx ON betty_workforce.learning_enrolments USING btree (person_id) INCLUDE (completion_date, completion_status, learning_hours) WHERE (completion_date IS NOT NULL);


--
-- Name: learning_enrolments_course_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_enrolments_course_id_idx ON betty_workforce.learning_enrolments USING btree (course_id);


--
-- Name: learning_enrolments_person_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_enrolments_person_idx ON betty_workforce.learning_enrolments USING btree (person_id);


--
-- Name: learning_enrolments_recommended_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX learning_enrolments_recommended_uidx ON betty_workforce.learning_enrolments USING btree (person_id, session_id, COALESCE(transaction_date, '1900-01-01'::date), COALESCE(completion_status, ''::text));


--
-- Name: learning_enrolments_session_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_enrolments_session_idx ON betty_workforce.learning_enrolments USING btree (session_id);


--
-- Name: learning_enrolments_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_enrolments_source_row_id_idx ON betty_workforce.learning_enrolments USING btree (source_row_id);


--
-- Name: learning_sessions_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX learning_sessions_natural_key_uidx ON betty_workforce.learning_sessions USING btree (course_id, COALESCE(session_code, ''::text), COALESCE(session_start_date, '1900-01-01'::date));


--
-- Name: learning_sessions_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX learning_sessions_source_row_id_idx ON betty_workforce.learning_sessions USING btree (source_row_id);


--
-- Name: m1_attrition_as_of_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_attrition_as_of_idx ON betty_workforce.m1_attrition_retention_fact USING btree (as_of_date);


--
-- Name: m1_attrition_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_attrition_country_idx ON betty_workforce.m1_attrition_retention_fact USING btree (country);


--
-- Name: m1_attrition_mlg_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_attrition_mlg_idx ON betty_workforce.m1_attrition_retention_fact USING btree (management_level_group);


--
-- Name: m1_attrition_retention_fact_natural_key; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m1_attrition_retention_fact_natural_key ON betty_workforce.m1_attrition_retention_fact USING btree (country, sup_org_l2, reinvention_partner, management_level_group, as_of_date) NULLS NOT DISTINCT;


--
-- Name: m1_attrition_retention_fact_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_attrition_retention_fact_source_row_id_idx ON betty_workforce.m1_attrition_retention_fact USING btree (source_row_id);


--
-- Name: m1_attrition_rp_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_attrition_rp_idx ON betty_workforce.m1_attrition_retention_fact USING btree (reinvention_partner);


--
-- Name: m1_oaob_campus_as_of_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_campus_as_of_idx ON betty_workforce.m1_oaob_campus_yield USING btree (as_of_date);


--
-- Name: m1_oaob_campus_yield_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_campus_yield_source_row_id_idx ON betty_workforce.m1_oaob_campus_yield USING btree (source_row_id);


--
-- Name: m1_oaob_cost_cut_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_cost_cut_idx ON betty_workforce.m1_oaob_cost_per_hire USING btree (cut_type, segment);


--
-- Name: m1_oaob_cost_per_hire_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_cost_per_hire_source_row_id_idx ON betty_workforce.m1_oaob_cost_per_hire USING btree (source_row_id);


--
-- Name: m1_oaob_hiring_as_of_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_hiring_as_of_idx ON betty_workforce.m1_oaob_hiring_fact USING btree (as_of_date);


--
-- Name: m1_oaob_hiring_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_hiring_country_idx ON betty_workforce.m1_oaob_hiring_fact USING btree (country);


--
-- Name: m1_oaob_hiring_fact_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_hiring_fact_source_row_id_idx ON betty_workforce.m1_oaob_hiring_fact USING btree (source_row_id);


--
-- Name: m1_oaob_hiring_mlg_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_hiring_mlg_idx ON betty_workforce.m1_oaob_hiring_fact USING btree (management_level_group);


--
-- Name: m1_oaob_hiring_rp_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_hiring_rp_idx ON betty_workforce.m1_oaob_hiring_fact USING btree (reinvention_partner);


--
-- Name: m1_oaob_market_competitive_offer_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_market_competitive_offer_source_row_id_idx ON betty_workforce.m1_oaob_market_competitive_offer USING btree (source_row_id);


--
-- Name: m1_oaob_offer_mlg_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m1_oaob_offer_mlg_idx ON betty_workforce.m1_oaob_market_competitive_offer USING btree (management_level_group);


--
-- Name: m4_competitor_watch_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_competitor_watch_natural_uidx ON betty_workforce.m4_competitor_watch USING btree (country_code, lower(competitor_name), sector_tag, source_file_name, as_of_date);


--
-- Name: m4_country_metrics_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_country_metrics_natural_uidx ON betty_workforce.m4_country_metrics USING btree (country_code, source_file_name, as_of_date);


--
-- Name: m4_glassdoor_reviews_country_date_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m4_glassdoor_reviews_country_date_idx ON betty_workforce.m4_glassdoor_reviews USING btree (country_code, review_datetime DESC);


--
-- Name: m4_glassdoor_reviews_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_glassdoor_reviews_natural_uidx ON betty_workforce.m4_glassdoor_reviews USING btree (review_id, source_file_name);


--
-- Name: m4_market_ingestion_batches_source_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_market_ingestion_batches_source_uidx ON betty_workforce.m4_market_ingestion_batches USING btree (lower(source_file_name), source_family, COALESCE(source_country, '__'::bpchar), as_of_date, source_version);


--
-- Name: m4_ranked_signals_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_ranked_signals_natural_uidx ON betty_workforce.m4_ranked_signals USING btree (country_code, signal_type, lower(label), source_file_name, as_of_date);


--
-- Name: m4_sentiment_signals_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_sentiment_signals_natural_uidx ON betty_workforce.m4_sentiment_signals USING btree (country_code, sentiment_topic, lower(metric_label), source_file_name, as_of_date);


--
-- Name: m4_talent_flow_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_talent_flow_natural_uidx ON betty_workforce.m4_talent_flow USING btree (country_code, lower(company_name), flow_direction, sector_tag, source_file_name, as_of_date);


--
-- Name: m4_tension_scores_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_tension_scores_natural_uidx ON betty_workforce.m4_tension_scores USING btree (country_code, sector_tag, lower(skill_category), source_file_name, as_of_date);


--
-- Name: m4_workforce_locations_batch_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m4_workforce_locations_batch_idx ON betty_workforce.m4_workforce_locations USING btree (m4_batch_id);


--
-- Name: m4_workforce_locations_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_workforce_locations_natural_uidx ON betty_workforce.m4_workforce_locations USING btree (country_code, lower(location_name), source_file_name, as_of_date);


--
-- Name: m4_workforce_trend_batch_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX m4_workforce_trend_batch_idx ON betty_workforce.m4_workforce_trend USING btree (m4_batch_id);


--
-- Name: m4_workforce_trend_natural_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX m4_workforce_trend_natural_uidx ON betty_workforce.m4_workforce_trend USING btree (country_code, source_file_name, as_of_date);


--
-- Name: market_companies_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX market_companies_natural_key_uidx ON betty_workforce.market_companies USING btree (lower(company_normalized_name), COALESCE(company_domain, ''::text));


--
-- Name: market_companies_sector_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX market_companies_sector_idx ON betty_workforce.market_companies USING btree (company_sector_tag);


--
-- Name: market_sources_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX market_sources_natural_key_uidx ON betty_workforce.market_sources USING btree (lower(source_name), COALESCE(source_url, ''::text), extraction_method);


--
-- Name: market_sources_source_identity_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX market_sources_source_identity_idx ON betty_workforce.market_sources USING btree (lower(source_name), source_country, extraction_method, posting_snapshot_date);


--
-- Name: market_trends_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX market_trends_natural_key_uidx ON betty_workforce.market_trends USING btree (trend_window, window_start_date, window_end_date, COALESCE(priority_sector, ''::text), COALESCE(role_family, ''::text), COALESCE(skill_name_normalized, ''::text));


--
-- Name: market_trends_skill_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX market_trends_skill_id_idx ON betty_workforce.market_trends USING btree (skill_id);


--
-- Name: mu_demands_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX mu_demands_country_idx ON betty_workforce.mu_demands USING btree (country_code);


--
-- Name: mu_demands_market_unit_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX mu_demands_market_unit_idx ON betty_workforce.mu_demands USING btree (market_unit);


--
-- Name: mu_demands_role_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX mu_demands_role_idx ON betty_workforce.mu_demands USING btree (role_id);


--
-- Name: mu_demands_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX mu_demands_source_row_id_idx ON betty_workforce.mu_demands USING btree (source_row_id);


--
-- Name: org_units_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX org_units_natural_key_uidx ON betty_workforce.org_units USING btree (org_unit_type, COALESCE(org_unit_code, ''::text), org_unit_name, COALESCE(country_code, ''::bpchar));


--
-- Name: org_units_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX org_units_source_row_id_idx ON betty_workforce.org_units USING btree (source_row_id);


--
-- Name: overall_demands_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX overall_demands_country_idx ON betty_workforce.overall_demands USING btree (country_code);


--
-- Name: overall_demands_role_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX overall_demands_role_idx ON betty_workforce.overall_demands USING btree (role_id);


--
-- Name: overall_demands_snapshot_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX overall_demands_snapshot_idx ON betty_workforce.overall_demands USING btree (snapshot_date);


--
-- Name: overall_demands_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX overall_demands_source_row_id_idx ON betty_workforce.overall_demands USING btree (source_row_id);


--
-- Name: people_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX people_country_idx ON betty_workforce.people USING btree (country_code);


--
-- Name: people_employee_number_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX people_employee_number_uidx ON betty_workforce.people USING btree (employee_number, worker_type) WHERE (employee_number IS NOT NULL);


--
-- Name: people_enterprise_id_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX people_enterprise_id_uidx ON betty_workforce.people USING btree (lower(enterprise_id), worker_type) WHERE (enterprise_id IS NOT NULL);


--
-- Name: people_org_unit_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX people_org_unit_idx ON betty_workforce.people USING btree (org_unit_id);


--
-- Name: people_people_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX people_people_key_uidx ON betty_workforce.people USING btree (people_key, worker_type) WHERE (people_key IS NOT NULL);


--
-- Name: people_role_family_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX people_role_family_idx ON betty_workforce.people USING btree (role_family);


--
-- Name: people_source_file_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX people_source_file_country_idx ON betty_workforce.people USING btree (source_file_id, country_code);


--
-- Name: people_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX people_source_row_id_idx ON betty_workforce.people USING btree (source_row_id);


--
-- Name: person_availability_signals_source_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX person_availability_signals_source_uidx ON betty_workforce.person_availability_signals USING btree (person_id, source_system);


--
-- Name: person_skills_skill_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX person_skills_skill_id_idx ON betty_workforce.person_skills USING btree (skill_id);


--
-- Name: person_skills_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX person_skills_source_row_id_idx ON betty_workforce.person_skills USING btree (source_row_id);


--
-- Name: proactive_demands_client_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX proactive_demands_client_idx ON betty_workforce.proactive_demands USING btree (lower(client_name));


--
-- Name: proactive_demands_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX proactive_demands_country_idx ON betty_workforce.proactive_demands USING btree (country_code);


--
-- Name: proactive_demands_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX proactive_demands_source_row_id_idx ON betty_workforce.proactive_demands USING btree (source_row_id);


--
-- Name: production_capability_aliases_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX production_capability_aliases_key_uidx ON betty_workforce.production_capability_aliases USING btree (lower(alias_text), alias_type, classification_rule_version);


--
-- Name: proficiency_validations_skill_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX proficiency_validations_skill_id_idx ON betty_workforce.proficiency_validations USING btree (skill_id);


--
-- Name: proficiency_validations_source_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX proficiency_validations_source_uidx ON betty_workforce.proficiency_validations USING btree (person_id, skill_id, validation_method);


--
-- Name: raw_workbook_rows_source_file_row_hash_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX raw_workbook_rows_source_file_row_hash_idx ON betty_workforce.raw_workbook_rows USING btree (source_file_id, row_hash);


--
-- Name: raw_workbook_rows_status_summary_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX raw_workbook_rows_status_summary_idx ON betty_workforce.raw_workbook_rows USING btree (source_file_id, normalization_status, normalized_target);


--
-- Name: readiness_capability_rule_overrides_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX readiness_capability_rule_overrides_scope_uidx ON betty_workforce.readiness_capability_rule_overrides USING btree (capability_key, COALESCE(country_code, 'ALL'::text));


--
-- Name: reference_datasets_lookup; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX reference_datasets_lookup ON betty_workforce.reference_datasets USING btree (dataset_key, country_code, sector) WHERE is_active;


--
-- Name: reference_datasets_one_active; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX reference_datasets_one_active ON betty_workforce.reference_datasets USING btree (country_code, sector, dataset_key) WHERE is_active;


--
-- Name: role_capability_targets_scope_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX role_capability_targets_scope_uidx ON betty_workforce.role_capability_targets USING btree (COALESCE(country_code, 'ALL'::text), lower(role_family), COALESCE(career_level, ''::text), capability_key);


--
-- Name: role_family_aliases_canonical_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX role_family_aliases_canonical_idx ON betty_workforce.role_family_aliases USING btree (canonical_role_family_key, review_status);


--
-- Name: role_family_aliases_source_raw_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX role_family_aliases_source_raw_uidx ON betty_workforce.role_family_aliases USING btree (source_system, lower(btrim(raw_role_family)), taxonomy_version);


--
-- Name: role_skill_category_country_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX role_skill_category_country_idx ON betty_workforce.role_skill USING btree (skill_category_group, role_id);


--
-- Name: sector_classifications_job_posting_sector_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX sector_classifications_job_posting_sector_idx ON betty_workforce.sector_classifications USING btree (job_posting_id, priority_sector);


--
-- Name: sector_classifications_market_company_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX sector_classifications_market_company_id_idx ON betty_workforce.sector_classifications USING btree (market_company_id);


--
-- Name: sector_classifications_sector_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX sector_classifications_sector_idx ON betty_workforce.sector_classifications USING btree (priority_sector);


--
-- Name: skill_evidence_signals_skill_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX skill_evidence_signals_skill_id_idx ON betty_workforce.skill_evidence_signals USING btree (skill_id);


--
-- Name: skill_evidence_signals_source_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX skill_evidence_signals_source_uidx ON betty_workforce.skill_evidence_signals USING btree (person_id, skill_id, evidence_type, evidence_source);


--
-- Name: skills_natural_key_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX skills_natural_key_uidx ON betty_workforce.skills USING btree (lower(skill_name), COALESCE(taxonomy_version, ''::text));


--
-- Name: skills_source_row_id_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX skills_source_row_id_idx ON betty_workforce.skills USING btree (source_row_id);


--
-- Name: supply_pipeline_role_stage_channel_uidx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE UNIQUE INDEX supply_pipeline_role_stage_channel_uidx ON betty_workforce.supply_pipeline USING btree (role_id, stage, COALESCE(channel, ''::text));


--
-- Name: supply_pipeline_stage_idx; Type: INDEX; Schema: betty_workforce; Owner: -
--

CREATE INDEX supply_pipeline_stage_idx ON betty_workforce.supply_pipeline USING btree (stage);


--
-- Name: insight_card_stream _RETURN; Type: RULE; Schema: betty_workforce; Owner: -
--

CREATE OR REPLACE VIEW betty_workforce.insight_card_stream AS
 SELECT ic.insight_card_id,
    ic.module_name,
    ic.headline,
    ic.evidence_summary,
    ic.recommended_action,
    ic.confidence_label,
    ic.severity_score,
    ic.country_scope,
    ic.industry_scope,
    ic.rbac_scope,
    ic.validation_status,
    array_agg(ipl.why_path ORDER BY ipl.link_order) FILTER (WHERE (ipl.why_path IS NOT NULL)) AS why_paths
   FROM (betty_workforce.insight_cards ic
     LEFT JOIN betty_workforce.insight_provenance_links ipl USING (insight_card_id))
  WHERE (ic.approved_for_executive IS TRUE)
  GROUP BY ic.insight_card_id;


--
-- Name: source_files guard_normalized_roster_source_version; Type: TRIGGER; Schema: betty_workforce; Owner: -
--

CREATE TRIGGER guard_normalized_roster_source_version BEFORE UPDATE OF source_family, snapshot_date, file_sha256, metadata ON betty_workforce.source_files FOR EACH ROW EXECUTE FUNCTION betty_workforce.guard_normalized_roster_source_version();


--
-- Name: people guard_roster_person_reassignment; Type: TRIGGER; Schema: betty_workforce; Owner: -
--

CREATE TRIGGER guard_roster_person_reassignment BEFORE UPDATE OF source_file_id, country_code ON betty_workforce.people FOR EACH ROW EXECUTE FUNCTION betty_workforce.guard_roster_person_reassignment();


--
-- Name: people record_roster_country_coverage; Type: TRIGGER; Schema: betty_workforce; Owner: -
--

CREATE TRIGGER record_roster_country_coverage AFTER INSERT OR UPDATE OF source_file_id, country_code ON betty_workforce.people FOR EACH ROW EXECUTE FUNCTION betty_workforce.record_roster_country_coverage();


--
-- Name: action_planning_scenarios action_planning_scenarios_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.action_planning_scenarios
    ADD CONSTRAINT action_planning_scenarios_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: action_planning_scenarios action_planning_scenarios_skill_requirement_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.action_planning_scenarios
    ADD CONSTRAINT action_planning_scenarios_skill_requirement_id_fkey FOREIGN KEY (skill_requirement_id) REFERENCES betty_workforce.world_tomorrow_skill_requirements(skill_requirement_id);


--
-- Name: ai_insights ai_insights_market_trend_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.ai_insights
    ADD CONSTRAINT ai_insights_market_trend_id_fkey FOREIGN KEY (market_trend_id) REFERENCES betty_workforce.market_trends(market_trend_id);


--
-- Name: ai_insights ai_insights_sector_classification_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.ai_insights
    ADD CONSTRAINT ai_insights_sector_classification_id_fkey FOREIGN KEY (sector_classification_id) REFERENCES betty_workforce.sector_classifications(sector_classification_id);


--
-- Name: atp_hc_fact atp_hc_fact_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.atp_hc_fact
    ADD CONSTRAINT atp_hc_fact_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: capability_intervention_feasibility capability_intervention_feasibility_capability_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.capability_intervention_feasibility
    ADD CONSTRAINT capability_intervention_feasibility_capability_key_fkey FOREIGN KEY (capability_key) REFERENCES betty_workforce.production_capabilities(capability_key);


--
-- Name: contingent_assignments contingent_assignments_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.contingent_assignments
    ADD CONSTRAINT contingent_assignments_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE SET NULL;


--
-- Name: contingent_assignments contingent_assignments_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.contingent_assignments
    ADD CONSTRAINT contingent_assignments_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id) ON DELETE CASCADE;


--
-- Name: contingent_assignments contingent_assignments_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.contingent_assignments
    ADD CONSTRAINT contingent_assignments_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id) ON DELETE CASCADE;


--
-- Name: course_capability_mappings course_capability_mappings_capability_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.course_capability_mappings
    ADD CONSTRAINT course_capability_mappings_capability_id_fkey FOREIGN KEY (capability_id) REFERENCES betty_workforce.capabilities(capability_id);


--
-- Name: course_capability_mappings course_capability_mappings_course_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.course_capability_mappings
    ADD CONSTRAINT course_capability_mappings_course_id_fkey FOREIGN KEY (course_id) REFERENCES betty_workforce.courses(course_id) ON DELETE CASCADE;


--
-- Name: courses courses_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.courses
    ADD CONSTRAINT courses_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: courses courses_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.courses
    ADD CONSTRAINT courses_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: dashboard_skills_readiness_snapshots dashboard_skills_readiness_snapshots_capability_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.dashboard_skills_readiness_snapshots
    ADD CONSTRAINT dashboard_skills_readiness_snapshots_capability_key_fkey FOREIGN KEY (capability_key) REFERENCES betty_workforce.production_capabilities(capability_key);


--
-- Name: data_quality_findings data_quality_findings_data_quality_check_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_findings
    ADD CONSTRAINT data_quality_findings_data_quality_check_id_fkey FOREIGN KEY (data_quality_check_id) REFERENCES betty_workforce.data_quality_checks(data_quality_check_id);


--
-- Name: data_quality_findings data_quality_findings_raw_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_findings
    ADD CONSTRAINT data_quality_findings_raw_row_id_fkey FOREIGN KEY (raw_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: data_quality_findings data_quality_findings_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_quality_findings
    ADD CONSTRAINT data_quality_findings_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: data_room_assets data_room_assets_supersedes_asset_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.data_room_assets
    ADD CONSTRAINT data_room_assets_supersedes_asset_id_fkey FOREIGN KEY (supersedes_asset_id) REFERENCES betty_workforce.data_room_assets(data_room_asset_id);


--
-- Name: demand_roles demand_roles_cluster_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_cluster_fkey FOREIGN KEY (cluster) REFERENCES betty_workforce.client_cluster(cluster);


--
-- Name: demand_roles demand_roles_fulfillment_channel_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_fulfillment_channel_fkey FOREIGN KEY (fulfillment_channel) REFERENCES betty_workforce.ref_fulfillment_channel(channel);


--
-- Name: demand_roles demand_roles_role_status_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_role_status_fkey FOREIGN KEY (role_status) REFERENCES betty_workforce.ref_supply_status(status);


--
-- Name: demand_roles demand_roles_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: demand_roles demand_roles_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.demand_roles
    ADD CONSTRAINT demand_roles_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: external_posting_role_family_mappings external_posting_role_family_map_canonical_role_family_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.external_posting_role_family_mappings
    ADD CONSTRAINT external_posting_role_family_map_canonical_role_family_key_fkey FOREIGN KEY (canonical_role_family_key) REFERENCES betty_workforce.role_family_taxonomy(canonical_role_family_key);


--
-- Name: external_posting_role_family_mappings external_posting_role_family_mappings_job_posting_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.external_posting_role_family_mappings
    ADD CONSTRAINT external_posting_role_family_mappings_job_posting_id_fkey FOREIGN KEY (job_posting_id) REFERENCES betty_workforce.job_postings(job_posting_id) ON DELETE CASCADE;


--
-- Name: human_reviews human_reviews_ai_insight_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.human_reviews
    ADD CONSTRAINT human_reviews_ai_insight_id_fkey FOREIGN KEY (ai_insight_id) REFERENCES betty_workforce.ai_insights(ai_insight_id);


--
-- Name: human_reviews human_reviews_sector_classification_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.human_reviews
    ADD CONSTRAINT human_reviews_sector_classification_id_fkey FOREIGN KEY (sector_classification_id) REFERENCES betty_workforce.sector_classifications(sector_classification_id);


--
-- Name: insight_provenance_links insight_provenance_links_insight_card_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.insight_provenance_links
    ADD CONSTRAINT insight_provenance_links_insight_card_id_fkey FOREIGN KEY (insight_card_id) REFERENCES betty_workforce.insight_cards(insight_card_id) ON DELETE CASCADE;


--
-- Name: insight_provenance_links insight_provenance_links_raw_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.insight_provenance_links
    ADD CONSTRAINT insight_provenance_links_raw_row_id_fkey FOREIGN KEY (raw_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: insight_provenance_links insight_provenance_links_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.insight_provenance_links
    ADD CONSTRAINT insight_provenance_links_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: job_posting_skills job_posting_skills_job_posting_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_posting_skills
    ADD CONSTRAINT job_posting_skills_job_posting_id_fkey FOREIGN KEY (job_posting_id) REFERENCES betty_workforce.job_postings(job_posting_id) ON DELETE CASCADE;


--
-- Name: job_posting_skills job_posting_skills_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_posting_skills
    ADD CONSTRAINT job_posting_skills_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: job_postings job_postings_market_company_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_postings
    ADD CONSTRAINT job_postings_market_company_id_fkey FOREIGN KEY (market_company_id) REFERENCES betty_workforce.market_companies(market_company_id);


--
-- Name: job_postings job_postings_market_source_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.job_postings
    ADD CONSTRAINT job_postings_market_source_id_fkey FOREIGN KEY (market_source_id) REFERENCES betty_workforce.market_sources(market_source_id);


--
-- Name: learning_enrolments learning_enrolments_course_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_course_id_fkey FOREIGN KEY (course_id) REFERENCES betty_workforce.courses(course_id);


--
-- Name: learning_enrolments learning_enrolments_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE SET NULL;


--
-- Name: learning_enrolments learning_enrolments_session_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_session_id_fkey FOREIGN KEY (session_id) REFERENCES betty_workforce.learning_sessions(session_id);


--
-- Name: learning_enrolments learning_enrolments_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: learning_enrolments learning_enrolments_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_enrolments
    ADD CONSTRAINT learning_enrolments_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: learning_sessions learning_sessions_course_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_sessions
    ADD CONSTRAINT learning_sessions_course_id_fkey FOREIGN KEY (course_id) REFERENCES betty_workforce.courses(course_id);


--
-- Name: learning_sessions learning_sessions_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_sessions
    ADD CONSTRAINT learning_sessions_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: learning_sessions learning_sessions_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.learning_sessions
    ADD CONSTRAINT learning_sessions_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m1_attrition_retention_fact m1_attrition_retention_fact_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_attrition_retention_fact
    ADD CONSTRAINT m1_attrition_retention_fact_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: m1_attrition_retention_fact m1_attrition_retention_fact_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_attrition_retention_fact
    ADD CONSTRAINT m1_attrition_retention_fact_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m1_oaob_campus_yield m1_oaob_campus_yield_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_campus_yield
    ADD CONSTRAINT m1_oaob_campus_yield_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: m1_oaob_campus_yield m1_oaob_campus_yield_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_campus_yield
    ADD CONSTRAINT m1_oaob_campus_yield_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m1_oaob_cost_per_hire m1_oaob_cost_per_hire_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_cost_per_hire
    ADD CONSTRAINT m1_oaob_cost_per_hire_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: m1_oaob_cost_per_hire m1_oaob_cost_per_hire_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_cost_per_hire
    ADD CONSTRAINT m1_oaob_cost_per_hire_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m1_oaob_hiring_fact m1_oaob_hiring_fact_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_hiring_fact
    ADD CONSTRAINT m1_oaob_hiring_fact_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: m1_oaob_hiring_fact m1_oaob_hiring_fact_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_hiring_fact
    ADD CONSTRAINT m1_oaob_hiring_fact_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m1_oaob_market_competitive_offer m1_oaob_market_competitive_offer_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_market_competitive_offer
    ADD CONSTRAINT m1_oaob_market_competitive_offer_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: m1_oaob_market_competitive_offer m1_oaob_market_competitive_offer_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m1_oaob_market_competitive_offer
    ADD CONSTRAINT m1_oaob_market_competitive_offer_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: m4_competitor_watch m4_competitor_watch_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_competitor_watch
    ADD CONSTRAINT m4_competitor_watch_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_country_metrics m4_country_metrics_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_country_metrics
    ADD CONSTRAINT m4_country_metrics_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_glassdoor_reviews m4_glassdoor_reviews_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_glassdoor_reviews
    ADD CONSTRAINT m4_glassdoor_reviews_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_ranked_signals m4_ranked_signals_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_ranked_signals
    ADD CONSTRAINT m4_ranked_signals_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_sentiment_signals m4_sentiment_signals_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_sentiment_signals
    ADD CONSTRAINT m4_sentiment_signals_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_talent_flow m4_talent_flow_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_talent_flow
    ADD CONSTRAINT m4_talent_flow_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_tension_scores m4_tension_scores_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_tension_scores
    ADD CONSTRAINT m4_tension_scores_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_workforce_locations m4_workforce_locations_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_workforce_locations
    ADD CONSTRAINT m4_workforce_locations_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: m4_workforce_trend m4_workforce_trend_m4_batch_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.m4_workforce_trend
    ADD CONSTRAINT m4_workforce_trend_m4_batch_id_fkey FOREIGN KEY (m4_batch_id) REFERENCES betty_workforce.m4_market_ingestion_batches(m4_batch_id) ON DELETE CASCADE;


--
-- Name: market_trends market_trends_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.market_trends
    ADD CONSTRAINT market_trends_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: mu_demands mu_demands_cluster_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.mu_demands
    ADD CONSTRAINT mu_demands_cluster_fkey FOREIGN KEY (cluster) REFERENCES betty_workforce.client_cluster(cluster);


--
-- Name: mu_demands mu_demands_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.mu_demands
    ADD CONSTRAINT mu_demands_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: mu_demands mu_demands_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.mu_demands
    ADD CONSTRAINT mu_demands_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: org_units org_units_parent_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.org_units
    ADD CONSTRAINT org_units_parent_org_unit_id_fkey FOREIGN KEY (parent_org_unit_id) REFERENCES betty_workforce.org_units(org_unit_id);


--
-- Name: org_units org_units_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.org_units
    ADD CONSTRAINT org_units_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: org_units org_units_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.org_units
    ADD CONSTRAINT org_units_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: overall_demands overall_demands_cluster_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.overall_demands
    ADD CONSTRAINT overall_demands_cluster_fkey FOREIGN KEY (cluster) REFERENCES betty_workforce.client_cluster(cluster);


--
-- Name: overall_demands overall_demands_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.overall_demands
    ADD CONSTRAINT overall_demands_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: overall_demands overall_demands_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.overall_demands
    ADD CONSTRAINT overall_demands_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: people people_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.people
    ADD CONSTRAINT people_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES betty_workforce.org_units(org_unit_id);


--
-- Name: people people_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.people
    ADD CONSTRAINT people_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: people people_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.people
    ADD CONSTRAINT people_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: person_availability_signals person_availability_signals_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_availability_signals
    ADD CONSTRAINT person_availability_signals_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE CASCADE;


--
-- Name: person_skills person_skills_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE CASCADE;


--
-- Name: person_skills person_skills_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: person_skills person_skills_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: person_skills person_skills_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.person_skills
    ADD CONSTRAINT person_skills_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: proactive_demands proactive_demands_cluster_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proactive_demands
    ADD CONSTRAINT proactive_demands_cluster_fkey FOREIGN KEY (cluster) REFERENCES betty_workforce.client_cluster(cluster);


--
-- Name: proactive_demands proactive_demands_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proactive_demands
    ADD CONSTRAINT proactive_demands_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: proactive_demands proactive_demands_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proactive_demands
    ADD CONSTRAINT proactive_demands_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: production_capability_aliases production_capability_aliases_capability_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.production_capability_aliases
    ADD CONSTRAINT production_capability_aliases_capability_key_fkey FOREIGN KEY (capability_key) REFERENCES betty_workforce.production_capabilities(capability_key);


--
-- Name: proficiency_validations proficiency_validations_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proficiency_validations
    ADD CONSTRAINT proficiency_validations_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE CASCADE;


--
-- Name: proficiency_validations proficiency_validations_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.proficiency_validations
    ADD CONSTRAINT proficiency_validations_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: raw_workbook_rows raw_workbook_rows_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.raw_workbook_rows
    ADD CONSTRAINT raw_workbook_rows_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id) ON DELETE CASCADE;


--
-- Name: readiness_capability_pillar readiness_capability_pillar_pillar_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.readiness_capability_pillar
    ADD CONSTRAINT readiness_capability_pillar_pillar_key_fkey FOREIGN KEY (pillar_key) REFERENCES betty_workforce.readiness_pillars(pillar_key);


--
-- Name: role_capability_targets role_capability_targets_capability_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_capability_targets
    ADD CONSTRAINT role_capability_targets_capability_key_fkey FOREIGN KEY (capability_key) REFERENCES betty_workforce.production_capabilities(capability_key);


--
-- Name: role_family_aliases role_family_aliases_canonical_role_family_key_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_family_aliases
    ADD CONSTRAINT role_family_aliases_canonical_role_family_key_fkey FOREIGN KEY (canonical_role_family_key) REFERENCES betty_workforce.role_family_taxonomy(canonical_role_family_key);


--
-- Name: role_skill role_skill_role_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.role_skill
    ADD CONSTRAINT role_skill_role_id_fkey FOREIGN KEY (role_id) REFERENCES betty_workforce.demand_roles(role_id) ON DELETE CASCADE;


--
-- Name: sector_classifications sector_classifications_job_posting_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.sector_classifications
    ADD CONSTRAINT sector_classifications_job_posting_id_fkey FOREIGN KEY (job_posting_id) REFERENCES betty_workforce.job_postings(job_posting_id) ON DELETE CASCADE;


--
-- Name: sector_classifications sector_classifications_market_company_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.sector_classifications
    ADD CONSTRAINT sector_classifications_market_company_id_fkey FOREIGN KEY (market_company_id) REFERENCES betty_workforce.market_companies(market_company_id);


--
-- Name: skill_evidence_signals skill_evidence_signals_person_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skill_evidence_signals
    ADD CONSTRAINT skill_evidence_signals_person_id_fkey FOREIGN KEY (person_id) REFERENCES betty_workforce.people(person_id) ON DELETE CASCADE;


--
-- Name: skill_evidence_signals skill_evidence_signals_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skill_evidence_signals
    ADD CONSTRAINT skill_evidence_signals_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- Name: skills skills_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skills
    ADD CONSTRAINT skills_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: skills skills_source_row_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.skills
    ADD CONSTRAINT skills_source_row_id_fkey FOREIGN KEY (source_row_id) REFERENCES betty_workforce.raw_workbook_rows(raw_row_id);


--
-- Name: source_files source_files_data_room_asset_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.source_files
    ADD CONSTRAINT source_files_data_room_asset_id_fkey FOREIGN KEY (data_room_asset_id) REFERENCES betty_workforce.data_room_assets(data_room_asset_id);


--
-- Name: source_files source_files_superseded_by_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.source_files
    ADD CONSTRAINT source_files_superseded_by_fkey FOREIGN KEY (superseded_by) REFERENCES betty_workforce.source_files(source_file_id);


--
-- Name: supply_pipeline supply_pipeline_channel_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.supply_pipeline
    ADD CONSTRAINT supply_pipeline_channel_fkey FOREIGN KEY (channel) REFERENCES betty_workforce.ref_fulfillment_channel(channel);


--
-- Name: supply_pipeline supply_pipeline_role_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.supply_pipeline
    ADD CONSTRAINT supply_pipeline_role_id_fkey FOREIGN KEY (role_id) REFERENCES betty_workforce.demand_roles(role_id) ON DELETE CASCADE;


--
-- Name: supply_pipeline supply_pipeline_stage_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.supply_pipeline
    ADD CONSTRAINT supply_pipeline_stage_fkey FOREIGN KEY (stage) REFERENCES betty_workforce.ref_supply_status(status);


--
-- Name: workforce_roster_coverage workforce_roster_coverage_source_file_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.workforce_roster_coverage
    ADD CONSTRAINT workforce_roster_coverage_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES betty_workforce.source_files(source_file_id) ON DELETE CASCADE;


--
-- Name: world_tomorrow_requirement_sets world_tomorrow_requirement_sets_source_asset_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.world_tomorrow_requirement_sets
    ADD CONSTRAINT world_tomorrow_requirement_sets_source_asset_id_fkey FOREIGN KEY (source_asset_id) REFERENCES betty_workforce.data_room_assets(data_room_asset_id);


--
-- Name: world_tomorrow_skill_requirements world_tomorrow_skill_requirements_requirement_set_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.world_tomorrow_skill_requirements
    ADD CONSTRAINT world_tomorrow_skill_requirements_requirement_set_id_fkey FOREIGN KEY (requirement_set_id) REFERENCES betty_workforce.world_tomorrow_requirement_sets(requirement_set_id) ON DELETE CASCADE;


--
-- Name: world_tomorrow_skill_requirements world_tomorrow_skill_requirements_skill_id_fkey; Type: FK CONSTRAINT; Schema: betty_workforce; Owner: -
--

ALTER TABLE ONLY betty_workforce.world_tomorrow_skill_requirements
    ADD CONSTRAINT world_tomorrow_skill_requirements_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES betty_workforce.skills(skill_id);


--
-- PostgreSQL database dump complete
--


