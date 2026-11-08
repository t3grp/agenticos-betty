-- 130 Skills readiness: six-pillar grouping, draft train/hire/at-risk rules and
-- a configurable "ready" definition. DRAFT - pending Bridget's review.
--
-- From the 29 Oct 2026 review with Bridget:
--  * Capabilities should be grouped into the six pillars of the SEA skills
--    template (Industry, Functional, Delivery, Client, Commercial, Early career
--    pipeline). The mapping is data (readiness_capability_pillar), not code.
--    A capability with no row is shown under an explicit "Unassigned" bucket
--    by the readiness_rule_outcomes view; it is never dropped.
--  * Each capability gap is classified Train / Hire / Borrow-Rent / At risk by
--    rules whose thresholds live in readiness_rule_settings and whose
--    per-capability exceptions live in readiness_capability_rule_overrides.
--    Every row is seeded review_status = 'draft'; the UI says so until a
--    reviewer marks them 'reviewed'.
--  * "Ready" is explicit. refresh_dashboard_skills_readiness_rollup() reads the
--    proficiency weights and the minimum counted proficiency from
--    readiness_rule_settings. Seeded values are exactly 083's weights (Master
--    1.0, Expert 0.9, Advanced 0.7, Intermediate 0.4, Beginner 0.15) with
--    ready_min_proficiency_rank = 1 (Beginner), so ready_depth, readiness_score
--    and the headline mean are unchanged until a setting is edited. Setting the
--    rank to 3 counts only Advanced and above as ready (levels below add 0).
--    Changed settings take effect at the next rollup refresh.
--  * readiness_rule_outcomes is a view over the rollup, so the rule outcome
--    follows every rollup refresh. It does not change the rollup's own
--    recommended_action column (083 thresholds), which other views still use.
--
-- Function body below is 083's verbatim except the two marked 130 edits.

create table if not exists betty_workforce.readiness_pillars (
  pillar_key text primary key,
  label text not null,
  description text not null,
  sort_order integer not null
);

create table if not exists betty_workforce.readiness_capability_pillar (
  capability_key text primary key,
  pillar_key text not null references betty_workforce.readiness_pillars(pillar_key),
  rationale text not null,
  review_status text not null default 'draft' check (review_status in ('draft', 'reviewed')),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.readiness_rule_settings (
  setting_key text primary key,
  setting_value numeric not null,
  unit text not null,
  rule_group text not null,
  description text not null,
  review_status text not null default 'draft' check (review_status in ('draft', 'reviewed')),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.readiness_capability_rule_overrides (
  override_id serial primary key,
  capability_key text not null,
  country_code text,
  forced_action text check (forced_action in ('Train', 'Hire', 'Borrow/Rent', 'At risk')),
  blocked_action text check (blocked_action in ('Train', 'Hire', 'Borrow/Rent', 'At risk')),
  replacement_action text check (replacement_action in ('Train', 'Hire', 'Borrow/Rent', 'At risk')),
  reason text not null,
  review_status text not null default 'draft' check (review_status in ('draft', 'reviewed')),
  updated_at timestamptz not null default now(),
  check (
    forced_action is not null
    or (blocked_action is not null and replacement_action is not null)
  )
);

create unique index if not exists readiness_capability_rule_overrides_scope_uidx
  on betty_workforce.readiness_capability_rule_overrides (capability_key, coalesce(country_code, 'ALL'));

insert into betty_workforce.readiness_pillars (pillar_key, label, description, sort_order) values
  ('industry', 'Industry', 'Sector and domain knowledge of the industries served.', 1),
  ('functional', 'Functional', 'Technical and functional craft: AI, cloud, data, security, architecture.', 2),
  ('delivery', 'Delivery', 'Delivering engagements: agile and programme delivery.', 3),
  ('client', 'Client', 'Client-facing and leadership skills: communication, relationships, leading teams.', 4),
  ('commercial', 'Commercial', 'Commercial acumen: pricing, deal shaping, growth.', 5),
  ('early_career', 'Early career pipeline', 'Graduate and early-career intake that feeds the other pillars.', 6)
on conflict (pillar_key) do nothing;

-- Draft mapping of the production capabilities (009) to pillars.
insert into betty_workforce.readiness_capability_pillar (capability_key, pillar_key, rationale) values
  ('AI_ADOPTION', 'functional', 'Technical craft; a functional capability.'),
  ('CLOUD_ENGINEERING', 'functional', 'Technical craft; a functional capability.'),
  ('CYBERSECURITY', 'functional', 'Technical craft; a functional capability.'),
  ('DATA_ENGINEERING', 'functional', 'Technical craft; a functional capability.'),
  ('ENTERPRISE_ARCHITECTURE', 'functional', 'Design discipline; a functional capability.'),
  ('AGILE_DELIVERY', 'delivery', 'How engagements are delivered.'),
  ('LEADERSHIP_COMMUNICATION', 'client', 'Client-facing communication and leadership.'),
  ('INDUSTRY_EXPERTISE', 'industry', 'Sector and domain knowledge.'),
  ('COMMERCIAL_ACUMEN', 'commercial', 'Commercial and deal skills.')
on conflict (capability_key) do nothing;

insert into betty_workforce.readiness_rule_settings (setting_key, setting_value, unit, rule_group, description) values
  ('ready_min_proficiency_rank', 1, 'rank 1-5', 'ready', 'Lowest proficiency counted as ready (1 Beginner, 2 Intermediate, 3 Advanced, 4 Expert, 5 Master). Levels below add 0 to ready depth. 1 keeps the existing formula; 3 counts Advanced and above only.'),
  ('weight_master', 1.0, 'weight', 'ready', 'Ready-depth weight of a Master (each person counts once, at their highest proficiency).'),
  ('weight_expert', 0.9, 'weight', 'ready', 'Ready-depth weight of an Expert.'),
  ('weight_advanced', 0.7, 'weight', 'ready', 'Ready-depth weight of an Advanced person.'),
  ('weight_intermediate', 0.4, 'weight', 'ready', 'Ready-depth weight of an Intermediate person.'),
  ('weight_beginner', 0.15, 'weight', 'ready', 'Ready-depth weight of a Beginner.'),
  ('at_risk_readiness_max', 50, 'readiness score', 'at_risk', 'At risk needs readiness below this.'),
  ('at_risk_expert_plus_max', 5, 'people', 'at_risk', 'At risk needs this many Expert or Master people, or fewer.'),
  ('at_risk_demand_growth_pct', 10, 'percent', 'at_risk', 'At risk needs job-posting demand up at least this much on the previous daily snapshot.'),
  ('borrow_readiness_max', 25, 'readiness score', 'borrow_rent', 'Borrow/Rent needs readiness below this.'),
  ('borrow_demand_min', 120, 'postings', 'borrow_rent', 'Borrow/Rent needs at least this many job postings (large, urgent demand).'),
  ('borrow_specialist_max', 10, 'people', 'borrow_rent', 'Borrow/Rent needs this many Advanced-or-above people, or fewer (thin specialist bench).'),
  ('train_bench_min', 50, 'people', 'train', 'Train when at least this many people sit at Intermediate or Advanced (a bench to build from).'),
  ('train_readiness_min', 60, 'readiness score', 'train', 'Train also when readiness is at least this, even with a thin bench (close to target).')
on conflict (setting_key) do nothing;

insert into betty_workforce.readiness_capability_rule_overrides (capability_key, country_code, blocked_action, replacement_action, reason) values
  ('CYBERSECURITY', null, 'Train', 'Hire', 'Niche specialist capability: build is not the default route, so a Train result becomes Hire. Borrow/Rent and At risk results still show (Bridget, 29 Oct review).')
on conflict do nothing;

create or replace view betty_workforce.readiness_rule_outcomes as
with s as (
  select max(setting_value) filter (where setting_key = 'at_risk_readiness_max') as at_risk_readiness_max,
         max(setting_value) filter (where setting_key = 'at_risk_expert_plus_max') as at_risk_expert_plus_max,
         max(setting_value) filter (where setting_key = 'at_risk_demand_growth_pct') as at_risk_demand_growth_pct,
         max(setting_value) filter (where setting_key = 'borrow_readiness_max') as borrow_readiness_max,
         max(setting_value) filter (where setting_key = 'borrow_demand_min') as borrow_demand_min,
         max(setting_value) filter (where setting_key = 'borrow_specialist_max') as borrow_specialist_max,
         max(setting_value) filter (where setting_key = 'train_bench_min') as train_bench_min,
         max(setting_value) filter (where setting_key = 'train_readiness_min') as train_readiness_min
  from betty_workforce.readiness_rule_settings
),
cap as (
  select coalesce(r.country_code, 'ALL') as country_code,
         r.capability_key,
         max(r.skill_name) as capability_name,
         max(r.readiness_score) as readiness_score,
         max(r.target_readiness_score) as target_readiness_score,
         max(r.market_demand) as market_demand,
         max(r.mapped_supply) as mapped_supply,
         max(r.specialist_supply) as specialist_supply,
         max(r.learning_support) as learning_support,
         coalesce(sum(r.people_count) filter (where lower(r.proficiency_level) in ('expert', 'master')), 0)::int as expert_plus,
         coalesce(sum(r.people_count) filter (where lower(r.proficiency_level) in ('intermediate', 'advanced')), 0)::int as bench
  from betty_workforce.dashboard_skills_readiness_rollup r
  where r.capability_key is not null
  group by 1, 2
),
withprior as (
  select c.*,
         prior.market_demand as prior_demand
  from cap c
  left join lateral (
    select sn.market_demand
    from betty_workforce.dashboard_skills_readiness_snapshots sn
    where sn.capability_key = c.capability_key
      and sn.country_code = c.country_code
      and sn.snapshot_date < current_date
    order by sn.snapshot_date desc
    limit 1
  ) prior on true
),
calc as (
  select w.*,
         case
           when w.readiness_score is null then 'Not assessed'
           when w.readiness_score >= w.target_readiness_score then 'On track'
           when w.readiness_score < s.at_risk_readiness_max
                and w.expert_plus <= s.at_risk_expert_plus_max
                and w.prior_demand > 0
                and w.market_demand >= w.prior_demand * (1 + s.at_risk_demand_growth_pct / 100.0) then 'At risk'
           when w.readiness_score < s.borrow_readiness_max
                and w.market_demand >= s.borrow_demand_min
                and w.specialist_supply <= s.borrow_specialist_max then 'Borrow/Rent'
           when w.bench >= s.train_bench_min or w.readiness_score >= s.train_readiness_min then 'Train'
           else 'Hire'
         end as computed_action,
         case
           when w.readiness_score is null then 'not_measured'
           when w.readiness_score >= w.target_readiness_score then 'on_track'
           when w.readiness_score < s.at_risk_readiness_max
                and w.expert_plus <= s.at_risk_expert_plus_max
                and w.prior_demand > 0
                and w.market_demand >= w.prior_demand * (1 + s.at_risk_demand_growth_pct / 100.0) then 'at_risk'
           when w.readiness_score < s.borrow_readiness_max
                and w.market_demand >= s.borrow_demand_min
                and w.specialist_supply <= s.borrow_specialist_max then 'borrow_rent'
           when w.bench >= s.train_bench_min then 'train_bench'
           when w.readiness_score >= s.train_readiness_min then 'train_readiness'
           else 'hire_thin_bench'
         end as computed_rule,
         case
           when w.readiness_score is null then 'No classified job-posting demand, so readiness is not measured and no rule is applied.'
           when w.readiness_score >= w.target_readiness_score then 'Readiness ' || w.readiness_score || ' is at or above the target of ' || w.target_readiness_score || '.'
           when w.readiness_score < s.at_risk_readiness_max
                and w.expert_plus <= s.at_risk_expert_plus_max
                and w.prior_demand > 0
                and w.market_demand >= w.prior_demand * (1 + s.at_risk_demand_growth_pct / 100.0) then
             'Readiness ' || w.readiness_score || ' is below ' || s.at_risk_readiness_max::int || ', only ' || w.expert_plus || ' Expert or Master people (limit ' || s.at_risk_expert_plus_max::int || '), and postings rose from ' || w.prior_demand || ' to ' || w.market_demand || '.'
           when w.readiness_score < s.borrow_readiness_max
                and w.market_demand >= s.borrow_demand_min
                and w.specialist_supply <= s.borrow_specialist_max then
             'Readiness ' || w.readiness_score || ' is below ' || s.borrow_readiness_max::int || ' against ' || w.market_demand || ' postings, with only ' || w.specialist_supply || ' Advanced-or-above people (limit ' || s.borrow_specialist_max::int || ').'
           when w.bench >= s.train_bench_min then
             w.bench || ' people at Intermediate or Advanced is a bench of at least ' || s.train_bench_min::int || ' to build from.'
           when w.readiness_score >= s.train_readiness_min then
             'Readiness ' || w.readiness_score || ' is at least ' || s.train_readiness_min::int || ', close enough to build despite a thin bench of ' || w.bench || '.'
           else
             'Readiness ' || w.readiness_score || ' with only ' || w.bench || ' people at Intermediate or Advanced (build needs ' || s.train_bench_min::int || '): hire.'
         end as computed_reason
  from withprior w
  cross join s
)
select c.country_code,
       c.capability_key,
       c.capability_name,
       coalesce(m.pillar_key, 'unassigned') as pillar_key,
       c.readiness_score,
       c.target_readiness_score,
       c.market_demand,
       c.mapped_supply,
       c.specialist_supply,
       c.expert_plus,
       c.bench,
       c.prior_demand,
       case
         when o.forced_action is not null then o.forced_action
         when o.blocked_action is not null and o.blocked_action = c.computed_action then o.replacement_action
         else c.computed_action
       end as action,
       case
         when o.forced_action is not null then 'override'
         when o.blocked_action is not null and o.blocked_action = c.computed_action then 'override'
         else c.computed_rule
       end as rule_key,
       case
         when o.forced_action is not null then 'Override: ' || o.reason
         when o.blocked_action is not null and o.blocked_action = c.computed_action then 'Override: ' || o.reason || ' (rule result was ' || c.computed_action || ': ' || c.computed_reason || ')'
         else c.computed_reason
       end as reason,
       (o.override_id is not null
         and (o.forced_action is not null or o.blocked_action = c.computed_action)) as override_applied,
       (
         coalesce(m.review_status, 'draft') = 'draft'
         or exists (select 1 from betty_workforce.readiness_rule_settings where review_status = 'draft')
         or coalesce(o.review_status, 'reviewed') = 'draft'
       ) as is_draft
from calc c
left join betty_workforce.readiness_capability_pillar m using (capability_key)
left join lateral (
  select ov.*
  from betty_workforce.readiness_capability_rule_overrides ov
  where ov.capability_key = c.capability_key
    and (ov.country_code is null or ov.country_code = c.country_code)
  order by case when ov.country_code = c.country_code then 0 else 1 end
  limit 1
) o on true;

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

select betty_workforce.refresh_dashboard_skills_readiness_rollup();
