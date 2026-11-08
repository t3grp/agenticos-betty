-- Person-level capability supply rollup for the M3 supply visuals (Phase 2).
--
-- The readiness rollup (migration 061) aggregates supply to (capability x
-- proficiency) but drops the person dimension, so the career-band, breadth,
-- adjacency, and skills-at-risk visuals cannot be derived from it. This table
-- keeps one row per (country, person, capability) with the person's management
-- level, proficiency weight, and departure flags. Refreshed by
-- refresh_dashboard_person_capability_rollup(), which is called from
-- refresh_dashboard_rollups() so every data load keeps it current.
--
-- Classification cost is amortised into a materialized CTE (each distinct
-- skill classified once, matching the approach in migration 061).

create table if not exists betty_workforce.dashboard_person_capability_rollup (
  country_code text not null,
  person_id uuid not null,
  capability_key text not null,
  capability_name text not null,
  management_level text,
  proficiency_weight numeric(6,2) not null default 0,
  roster_exited boolean not null default false,
  terminated_12m boolean not null default false,
  snapshot_date date not null,
  primary key (country_code, person_id, capability_key)
);

create index if not exists dashboard_person_capability_country_idx
  on betty_workforce.dashboard_person_capability_rollup (country_code);

create or replace function betty_workforce.refresh_dashboard_person_capability_rollup()
returns void
language plpgsql
as $$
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

comment on function betty_workforce.refresh_dashboard_person_capability_rollup() is
  'Rebuilds the person-level capability supply rollup for the M3 supply visuals (migration 091).';

-- Keep every data load refreshing the person-capability supply rollup too.
create or replace function betty_workforce.refresh_dashboard_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups();
  perform betty_workforce.refresh_dashboard_serving_rollups();
  perform betty_workforce.refresh_dashboard_person_capability_rollup();
end;
$$;

comment on function betty_workforce.refresh_dashboard_rollups() is
  'Refreshes every SQL-built dashboard rollup (analytics + serving + person capability). Called after data loads; see migrations 066 and 091.';

-- Backfill now so the supply visuals render before the next data load.
select betty_workforce.refresh_dashboard_person_capability_rollup();