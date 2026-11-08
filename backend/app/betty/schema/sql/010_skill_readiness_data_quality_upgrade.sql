create table if not exists betty_workforce.skill_evidence_signals (
  skill_evidence_id uuid primary key default gen_random_uuid(),
  person_id uuid not null references betty_workforce.people(person_id) on delete cascade,
  skill_id uuid not null references betty_workforce.skills(skill_id),
  evidence_type text not null check (evidence_type in ('project', 'certification', 'assessment', 'manager_validation', 'self_report', 'learning')),
  evidence_source text not null,
  evidence_date date,
  confidence_score integer not null check (confidence_score between 0 and 100),
  created_at timestamptz not null default now()
);

create unique index if not exists skill_evidence_signals_source_uidx
  on betty_workforce.skill_evidence_signals (person_id, skill_id, evidence_type, evidence_source);

create table if not exists betty_workforce.proficiency_validations (
  proficiency_validation_id uuid primary key default gen_random_uuid(),
  person_id uuid not null references betty_workforce.people(person_id) on delete cascade,
  skill_id uuid not null references betty_workforce.skills(skill_id),
  validated_level text not null,
  validation_method text not null check (validation_method in ('assessment', 'manager_validation', 'certification', 'project_delivery')),
  validation_score integer check (validation_score between 0 and 100),
  validated_at date not null,
  expires_at date,
  created_at timestamptz not null default now()
);

create unique index if not exists proficiency_validations_source_uidx
  on betty_workforce.proficiency_validations (person_id, skill_id, validation_method);

create table if not exists betty_workforce.course_capability_outcomes (
  course_capability_outcome_id uuid primary key default gen_random_uuid(),
  course_id uuid not null references betty_workforce.courses(course_id) on delete cascade,
  capability_key text not null references betty_workforce.production_capabilities(capability_key),
  outcome_strength integer not null check (outcome_strength between 0 and 100),
  expected_proficiency_lift numeric not null default 0,
  evidence_basis text not null,
  created_at timestamptz not null default now(),
  unique (course_id, capability_key)
);

create table if not exists betty_workforce.role_capability_targets (
  role_capability_target_id uuid primary key default gen_random_uuid(),
  country_code text,
  role_family text not null,
  career_level text,
  capability_key text not null references betty_workforce.production_capabilities(capability_key),
  target_readiness_score integer not null check (target_readiness_score between 0 and 100),
  minimum_specialist_supply integer not null default 0,
  business_criticality integer not null check (business_criticality between 1 and 5),
  created_at timestamptz not null default now()
);

create unique index if not exists role_capability_targets_scope_uidx
  on betty_workforce.role_capability_targets (coalesce(country_code, 'ALL'), lower(role_family), coalesce(career_level, ''), capability_key);

create table if not exists betty_workforce.person_availability_signals (
  person_availability_id uuid primary key default gen_random_uuid(),
  person_id uuid not null references betty_workforce.people(person_id) on delete cascade,
  allocation_status text not null check (allocation_status in ('available_now', 'available_soon', 'allocated', 'unknown')),
  availability_date date,
  mobility_scope text not null default 'unknown',
  billability_status text not null default 'unknown',
  source_system text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists person_availability_signals_source_uidx
  on betty_workforce.person_availability_signals (person_id, source_system);

create table if not exists betty_workforce.capability_intervention_feasibility (
  capability_key text primary key references betty_workforce.production_capabilities(capability_key),
  build_capacity_score integer not null check (build_capacity_score between 0 and 100),
  buy_market_supply_score integer not null check (buy_market_supply_score between 0 and 100),
  borrow_partner_score integer not null check (borrow_partner_score between 0 and 100),
  rent_vendor_score integer not null check (rent_vendor_score between 0 and 100),
  estimated_lead_time_weeks integer not null,
  estimated_cost_band text not null check (estimated_cost_band in ('low', 'medium', 'high')),
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.dashboard_skills_readiness_snapshots (
  snapshot_id uuid primary key default gen_random_uuid(),
  snapshot_date date not null default current_date,
  country_code text not null default 'ALL',
  capability_key text not null references betty_workforce.production_capabilities(capability_key),
  readiness_score integer not null,
  target_readiness_score integer not null,
  readiness_gap integer not null,
  mapped_supply integer not null,
  available_supply integer not null,
  specialist_supply integer not null,
  market_demand integer not null,
  recommended_action text not null,
  confidence_score integer not null,
  created_at timestamptz not null default now(),
  unique (snapshot_date, country_code, capability_key)
);

alter table betty_workforce.dashboard_skills_readiness_rollup
  add column if not exists evidence_confidence_score integer not null default 0,
  add column if not exists evidence_freshness_days integer,
  add column if not exists validated_supply integer not null default 0,
  add column if not exists available_supply numeric not null default 0,
  add column if not exists target_readiness_score integer not null default 70,
  add column if not exists readiness_gap integer not null default 0,
  add column if not exists threshold_status text not null default 'Not assessed',
  add column if not exists build_capacity_score integer not null default 0,
  add column if not exists buy_market_supply_score integer not null default 0,
  add column if not exists borrow_partner_score integer not null default 0,
  add column if not exists rent_vendor_score integer not null default 0,
  add column if not exists intervention_feasibility text not null default 'Unknown',
  add column if not exists trend_direction text not null default 'Flat',
  add column if not exists previous_readiness_score integer;

insert into betty_workforce.skill_evidence_signals (
  person_id,
  skill_id,
  evidence_type,
  evidence_source,
  evidence_date,
  confidence_score
)
select ps.person_id,
       ps.skill_id,
       case when ps.proficiency_score is not null then 'assessment' else 'self_report' end,
       'derived_from_person_skills',
       coalesce(ps.source_snapshot_date, p.source_snapshot_date, current_date - interval '365 days')::date,
       case lower(coalesce(ps.proficiency_level, ''))
         when 'master' then 95
         when 'expert' then 90
         when 'advanced' then 82
         when 'intermediate' then 68
         when 'beginner' then 55
         else 45
       end
from betty_workforce.person_skills ps
join betty_workforce.people p using (person_id)
join betty_workforce.skills sk using (skill_id)
cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c
where p.worker_type = 'employee'
  and c.classification_status = 'auto_classified'
on conflict (person_id, skill_id, evidence_type, evidence_source) do update set
  evidence_date = excluded.evidence_date,
  confidence_score = excluded.confidence_score;

insert into betty_workforce.proficiency_validations (
  person_id,
  skill_id,
  validated_level,
  validation_method,
  validation_score,
  validated_at,
  expires_at
)
select ps.person_id,
       ps.skill_id,
       coalesce(ps.proficiency_level, 'Unspecified'),
       case when ps.proficiency_score is not null then 'assessment' else 'project_delivery' end,
       coalesce(
         round(ps.proficiency_score)::int,
         case lower(coalesce(ps.proficiency_level, ''))
           when 'master' then 95
           when 'expert' then 90
           when 'advanced' then 82
           when 'intermediate' then 68
           when 'beginner' then 55
           else 45
         end
       ),
       coalesce(ps.source_snapshot_date, current_date - interval '365 days')::date,
       (coalesce(ps.source_snapshot_date, current_date - interval '365 days') + interval '730 days')::date
from betty_workforce.person_skills ps
join betty_workforce.people p using (person_id)
join betty_workforce.skills sk using (skill_id)
cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c
where p.worker_type = 'employee'
  and c.classification_status = 'auto_classified'
  and lower(coalesce(ps.proficiency_level, '')) in ('intermediate', 'advanced', 'expert', 'master')
on conflict (person_id, skill_id, validation_method) do update set
  validated_level = excluded.validated_level,
  validation_score = excluded.validation_score,
  validated_at = excluded.validated_at,
  expires_at = excluded.expires_at;

insert into betty_workforce.course_capability_outcomes (
  course_id,
  capability_key,
  outcome_strength,
  expected_proficiency_lift,
  evidence_basis
)
select cr.course_id,
       c.capability_key,
       case c.classification_confidence when 'high' then 85 when 'medium' then 65 else 40 end,
       case c.classification_confidence when 'high' then 0.25 when 'medium' then 0.15 else 0.05 end,
       'derived_from_course_title_and_capability_category'
from betty_workforce.courses cr
cross join lateral betty_workforce.classify_capability_text(coalesce(cr.course_title, '') || ' ' || coalesce(cr.capability_category, '')) c
where c.classification_status = 'auto_classified'
on conflict (course_id, capability_key) do update set
  outcome_strength = excluded.outcome_strength,
  expected_proficiency_lift = excluded.expected_proficiency_lift,
  evidence_basis = excluded.evidence_basis;

insert into betty_workforce.role_capability_targets (
  country_code,
  role_family,
  career_level,
  capability_key,
  target_readiness_score,
  minimum_specialist_supply,
  business_criticality
)
select null,
       'All roles',
       null,
       capability_key,
       case capability_key
         when 'AI_ADOPTION' then 85
         when 'CLOUD_ENGINEERING' then 82
         when 'CYBERSECURITY' then 88
         when 'DATA_ENGINEERING' then 80
         when 'ENTERPRISE_ARCHITECTURE' then 78
         when 'AGILE_DELIVERY' then 72
         else 70
       end,
       case capability_key
         when 'AI_ADOPTION' then 250
         when 'CLOUD_ENGINEERING' then 150
         when 'CYBERSECURITY' then 120
         when 'DATA_ENGINEERING' then 180
         else 75
       end,
       case capability_key
         when 'AI_ADOPTION' then 5
         when 'CLOUD_ENGINEERING' then 5
         when 'CYBERSECURITY' then 5
         when 'DATA_ENGINEERING' then 4
         else 3
       end
from betty_workforce.production_capabilities
where capability_key <> 'LOW_SIGNAL_UNMAPPED'
on conflict (coalesce(country_code, 'ALL'), lower(role_family), coalesce(career_level, ''), capability_key) do update set
  target_readiness_score = excluded.target_readiness_score,
  minimum_specialist_supply = excluded.minimum_specialist_supply,
  business_criticality = excluded.business_criticality;

insert into betty_workforce.person_availability_signals (
  person_id,
  allocation_status,
  availability_date,
  mobility_scope,
  billability_status,
  source_system
)
select person_id,
       case
         when worker_type = 'contingent' then 'allocated'
         when lower(coalesce(employment_status, 'active')) like '%active%' and hire_date is not null and hire_date <= current_date - interval '18 months' then 'available_now'
         when lower(coalesce(employment_status, 'active')) like '%active%' then 'available_soon'
         else 'unknown'
       end,
       case
         when lower(coalesce(employment_status, 'active')) like '%active%' then current_date
         else null
       end,
       coalesce(country_code::text, 'unknown'),
       case when worker_type = 'employee' then 'internal_employee' else 'contingent' end,
       'derived_from_people_snapshot'
from betty_workforce.people
on conflict (person_id, source_system) do update set
  allocation_status = excluded.allocation_status,
  availability_date = excluded.availability_date,
  mobility_scope = excluded.mobility_scope,
  billability_status = excluded.billability_status;

insert into betty_workforce.capability_intervention_feasibility (
  capability_key,
  build_capacity_score,
  buy_market_supply_score,
  borrow_partner_score,
  rent_vendor_score,
  estimated_lead_time_weeks,
  estimated_cost_band
)
select capability_key,
       case when capability_key in ('AI_ADOPTION', 'AGILE_DELIVERY', 'DATA_ENGINEERING') then 75 else 55 end,
       case when capability_key in ('CLOUD_ENGINEERING', 'CYBERSECURITY', 'DATA_ENGINEERING') then 70 else 45 end,
       60,
       case when capability_key in ('CYBERSECURITY', 'CLOUD_ENGINEERING') then 75 else 50 end,
       case when capability_key in ('AI_ADOPTION', 'AGILE_DELIVERY') then 8 else 14 end,
       case when capability_key in ('CYBERSECURITY', 'CLOUD_ENGINEERING') then 'high' else 'medium' end
from betty_workforce.production_capabilities
where capability_key <> 'LOW_SIGNAL_UNMAPPED'
on conflict (capability_key) do update set
  build_capacity_score = excluded.build_capacity_score,
  buy_market_supply_score = excluded.buy_market_supply_score,
  borrow_partner_score = excluded.borrow_partner_score,
  rent_vendor_score = excluded.rent_vendor_score,
  estimated_lead_time_weeks = excluded.estimated_lead_time_weeks,
  estimated_cost_band = excluded.estimated_cost_band;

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
      and p.proname = 'refresh_dashboard_analytics_rollups_quality_base'
  ) then
    alter function betty_workforce.refresh_dashboard_analytics_rollups() rename to refresh_dashboard_analytics_rollups_quality_base;
  end if;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_quality_base();

  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  person_skill as (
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
    join betty_workforce.people p
      on p.worker_type = 'employee'
     and (s.country_code is null or p.country_code = s.country_code)
    join betty_workforce.person_skills ps using (person_id)
    join betty_workforce.skills sk using (skill_id)
    cross join lateral betty_workforce.classify_capability_text(sk.skill_name) c
    where c.classification_status = 'auto_classified'
  ),
  person_capability as (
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
  latest_availability as (
    select distinct on (person_id)
           person_id,
           allocation_status
    from betty_workforce.person_availability_signals
    order by person_id, created_at desc
  ),
  quality as (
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
  enriched as (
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

select betty_workforce.refresh_dashboard_analytics_rollups();
