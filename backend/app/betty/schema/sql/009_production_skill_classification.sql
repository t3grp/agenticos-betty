create table if not exists betty_workforce.production_capabilities (
  capability_key text primary key,
  display_name text not null,
  capability_domain text not null,
  skill_type text not null check (skill_type in ('hard', 'soft', 'hybrid')),
  strategic_priority integer not null default 50,
  classification_rule_version text not null default 'skill-readiness-v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.production_capability_aliases (
  capability_alias_id uuid primary key default gen_random_uuid(),
  capability_key text not null references betty_workforce.production_capabilities(capability_key),
  alias_text text not null,
  alias_type text not null check (alias_type in ('exact', 'synonym', 'pattern', 'fallback')),
  classification_confidence text not null check (classification_confidence in ('high', 'medium', 'low')),
  classification_rationale text not null,
  classification_rule_version text not null default 'skill-readiness-v1',
  created_at timestamptz not null default now()
);

create unique index if not exists production_capability_aliases_key_uidx
  on betty_workforce.production_capability_aliases (lower(alias_text), alias_type, classification_rule_version);

insert into betty_workforce.production_capabilities (
  capability_key,
  display_name,
  capability_domain,
  skill_type,
  strategic_priority
) values
  ('AI_ADOPTION', 'AI Adoption', 'AI and Automation', 'hybrid', 100),
  ('CLOUD_ENGINEERING', 'Cloud Engineering', 'Technology', 'hard', 95),
  ('CYBERSECURITY', 'Cybersecurity', 'Technology Risk', 'hard', 95),
  ('DATA_ENGINEERING', 'Data Engineering', 'Data and Analytics', 'hard', 90),
  ('ENTERPRISE_ARCHITECTURE', 'Enterprise Architecture', 'Architecture', 'hard', 88),
  ('AGILE_DELIVERY', 'Agile Delivery', 'Delivery', 'hybrid', 75),
  ('LEADERSHIP_COMMUNICATION', 'Leadership Communication', 'Leadership', 'soft', 70),
  ('INDUSTRY_EXPERTISE', 'Industry Expertise', 'Industry', 'hard', 72),
  ('COMMERCIAL_ACUMEN', 'Commercial Acumen', 'Commercial', 'hybrid', 68),
  ('LOW_SIGNAL_UNMAPPED', 'Low Signal Unmapped', 'Data Confidence', 'hybrid', 1)
on conflict (capability_key) do update set
  display_name = excluded.display_name,
  capability_domain = excluded.capability_domain,
  skill_type = excluded.skill_type,
  strategic_priority = excluded.strategic_priority,
  updated_at = now();

insert into betty_workforce.production_capability_aliases (
  capability_key,
  alias_text,
  alias_type,
  classification_confidence,
  classification_rationale
) values
  ('AI_ADOPTION', 'ai', 'exact', 'high', 'Exact AI alias matched.'),
  ('AI_ADOPTION', 'artificial intelligence', 'synonym', 'high', 'AI synonym matched.'),
  ('AI_ADOPTION', 'genai', 'synonym', 'high', 'Generative AI synonym matched.'),
  ('AI_ADOPTION', 'ai agents', 'synonym', 'high', 'Agentic AI synonym matched.'),
  ('AI_ADOPTION', 'prompt engineering', 'synonym', 'high', 'Prompt workflow synonym matched.'),
  ('CLOUD_ENGINEERING', 'aws', 'exact', 'high', 'AWS cloud alias matched.'),
  ('CLOUD_ENGINEERING', 'azure', 'exact', 'high', 'Azure cloud alias matched.'),
  ('CLOUD_ENGINEERING', 'gcp', 'exact', 'high', 'Google Cloud alias matched.'),
  ('CLOUD_ENGINEERING', 'cloud architecture', 'synonym', 'high', 'Cloud architecture synonym matched.'),
  ('CYBERSECURITY', 'cybersecurity', 'exact', 'high', 'Cybersecurity alias matched.'),
  ('CYBERSECURITY', 'iam', 'exact', 'high', 'Identity access management alias matched.'),
  ('CYBERSECURITY', 'zero trust', 'synonym', 'high', 'Zero trust synonym matched.'),
  ('DATA_ENGINEERING', 'sql', 'exact', 'high', 'SQL data skill alias matched.'),
  ('DATA_ENGINEERING', 'etl', 'exact', 'high', 'ETL data skill alias matched.'),
  ('DATA_ENGINEERING', 'data engineering', 'synonym', 'high', 'Data engineering synonym matched.'),
  ('ENTERPRISE_ARCHITECTURE', 'solution architecture', 'synonym', 'high', 'Solution architecture synonym matched.'),
  ('ENTERPRISE_ARCHITECTURE', 'applications architecture', 'synonym', 'high', 'Application architecture synonym matched.'),
  ('AGILE_DELIVERY', 'agile', 'exact', 'medium', 'Agile delivery alias matched.'),
  ('AGILE_DELIVERY', 'scrum', 'exact', 'medium', 'Scrum delivery alias matched.'),
  ('LEADERSHIP_COMMUNICATION', 'leadership', 'exact', 'medium', 'Leadership alias matched.'),
  ('LEADERSHIP_COMMUNICATION', 'stakeholder management', 'synonym', 'medium', 'Stakeholder management synonym matched.'),
  ('INDUSTRY_EXPERTISE', 'banking', 'exact', 'medium', 'Banking industry alias matched.'),
  ('INDUSTRY_EXPERTISE', 'insurance', 'exact', 'medium', 'Insurance industry alias matched.'),
  ('INDUSTRY_EXPERTISE', 'public sector', 'synonym', 'medium', 'Public sector synonym matched.'),
  ('COMMERCIAL_ACUMEN', 'sales', 'exact', 'medium', 'Sales commercial alias matched.'),
  ('COMMERCIAL_ACUMEN', 'pricing', 'exact', 'medium', 'Pricing commercial alias matched.')
on conflict (lower(alias_text), alias_type, classification_rule_version) do update set
  capability_key = excluded.capability_key,
  classification_confidence = excluded.classification_confidence,
  classification_rationale = excluded.classification_rationale;

create or replace function betty_workforce.normalize_capability_signal(source_text text)
returns text
language sql
immutable
as $$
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

create or replace function betty_workforce.classify_capability_text(source_text text)
returns table (
  capability_key text,
  display_name text,
  classification_status text,
  classification_confidence text,
  classification_rule_version text,
  classification_rationale text,
  source_signal text
)
language sql
stable
as $$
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

alter table betty_workforce.dashboard_skills_readiness_rollup
  add column if not exists capability_key text,
  add column if not exists classification_status text,
  add column if not exists classification_confidence text,
  add column if not exists classification_rule_version text,
  add column if not exists classification_rationale text,
  add column if not exists source_signal text,
  add column if not exists readiness_score integer not null default 0,
  add column if not exists ready_depth numeric not null default 0,
  add column if not exists mapped_supply integer not null default 0,
  add column if not exists specialist_supply integer not null default 0,
  add column if not exists market_demand integer not null default 0,
  add column if not exists demand_gap numeric not null default 0,
  add column if not exists learning_support integer not null default 0,
  add column if not exists recommended_action text not null default 'Monitor',
  add column if not exists confidence_score integer not null default 0,
  add column if not exists low_signal_count integer not null default 0;

alter table betty_workforce.dashboard_learning_capability_rollup
  add column if not exists capability_key text,
  add column if not exists classification_status text,
  add column if not exists classification_rule_version text,
  add column if not exists source_signal text;

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'betty_workforce'
      and p.proname = 'refresh_dashboard_analytics_rollups'
  )
  and not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'betty_workforce'
      and p.proname = 'refresh_dashboard_analytics_rollups_base'
  ) then
    alter function betty_workforce.refresh_dashboard_analytics_rollups() rename to refresh_dashboard_analytics_rollups_base;
  end if;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_base();

  delete from betty_workforce.dashboard_skills_readiness_rollup;
  delete from betty_workforce.dashboard_learning_capability_rollup;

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
    join betty_workforce.people p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.person_skills ps using (person_id)
    join betty_workforce.skills sk using (skill_id)
    cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c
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
    join betty_workforce.courses cr using (course_id)
    left join betty_workforce.people p using (person_id)
    cross join lateral betty_workforce.classify_capability_text(coalesce(cr.course_title, '') || ' ' || coalesce(cr.capability_category, '')) c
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
    join capability_supply cs using (country_code, capability_key)
    left join market_demand md using (country_code, capability_key)
    left join learning_support ls using (country_code, capability_key)
    left join low_signal l using (country_code)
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
  classified as (
    select s.country_code,
           c.capability_key,
           c.display_name,
           c.classification_status,
           c.classification_confidence,
           c.classification_rule_version,
           c.classification_rationale,
           c.source_signal,
           count(*)::int as enrolment_count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join betty_workforce.courses cr using (course_id)
    left join betty_workforce.people p using (person_id)
    cross join lateral betty_workforce.classify_capability_text(coalesce(cr.course_title, '') || ' ' || coalesce(cr.capability_category, '')) c
    where p.person_id is null
       or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
    group by 1, 2, 3, 4, 5, 6, 7, 8
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by case when classification_status = 'auto_classified' then 0 else 1 end,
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
  where rank_order <= 10;
end;
$$;

select betty_workforce.refresh_dashboard_analytics_rollups();
