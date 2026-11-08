-- Workforce membership rule: write-side fix for #137 (leavers never retired,
-- termination_date empty, employment_status mis-mapped, skills-only stubs).
--
-- 035 made people_current "rows on the newest snapshot of each source family".
-- That was the read-side fix for #136. It left three holes:
--   1. nothing ever MARKED a leaver, so each new headcount load grows a stale
--      cohort that only the view hides;
--   2. employment_status held the workbook's Yes/No "Active Status" flag, not a
--      status, so no status filter could be trusted;
--   3. person rows minted by the skills/learning builders (worker_type
--      'employee', source family skills_specialisations / learning_activity)
--      counted as headcount although they appear in no roster file.
--
-- THE MEMBERSHIP RULE (single source of truth; downstream #177/#178/#194/#195
-- read people_current and inherit it). A betty_workforce.people row is a
-- current workforce member iff ALL of:
--   a. its source file belongs to a ROSTER family -- 'employee_headcount' or
--      'contingent_workforce' (see workforce_roster_families());
--   b. that file is the newest dated snapshot of its family;
--   c. employment_status is not 'separated';
--   d. termination_date is null or later than that snapshot date.
-- Everything else stays in betty_workforce.people (attrition analysis,
-- rollback, skills evidence) but is not a member.
--
-- Leaver retirement: retire_absent_roster_people() stamps
-- roster_exit_snapshot_date on every roster-family row still pointing at a
-- superseded snapshot (the loader upserts present people onto the new file, so
-- anyone left behind was absent from it). termination_date is NOT invented --
-- the source gave no date -- so the inferred exit lives in its own column.
-- employment_status is left as the source reported it.
--
-- employment_status vocabulary after this migration: 'active', 'inactive',
-- 'separated', or null (unknown). Derived from the retained payload fields
-- 'Separated Flag' (Yes -> separated) and 'Active Status' (Yes -> active,
-- No -> inactive). 'inactive' is NOT excluded by the rule: Workday headcount
-- reports list people on leave as inactive and they are still headcount.

alter table betty_workforce.people
  add column if not exists roster_exit_snapshot_date date;

comment on column betty_workforce.people.roster_exit_snapshot_date is
  'Snapshot date of the first roster load this person was absent from '
  '(inferred leaver). Null while on the current roster. Set by '
  'betty_workforce.retire_absent_roster_people(); see migration 040.';

create or replace function betty_workforce.workforce_roster_families()
returns text[]
language sql
immutable
as $$ select array['employee_headcount', 'contingent_workforce']::text[] $$;

create or replace function betty_workforce.normalize_employment_status(
  active_status text,
  separated_flag text
)
returns text
language sql
immutable
as $$
  select case
    when lower(btrim(coalesce(separated_flag, ''))) in ('yes', 'y', 'true', '1') then 'separated'
    when lower(btrim(coalesce(active_status, ''))) in ('yes', 'y', 'true', '1', 'active') then 'active'
    when lower(btrim(coalesce(active_status, ''))) in ('no', 'n', 'false', '0', 'inactive') then 'inactive'
    when lower(btrim(coalesce(active_status, ''))) in ('separated', 'terminated') then 'separated'
    else null
  end
$$;

-- Backfill: re-derive status from the governed payload, which retains both
-- source flags. Rows whose payload carries neither keep a null status rather
-- than the raw 'Yes'.
update betty_workforce.people
set employment_status = betty_workforce.normalize_employment_status(
      source_row_payload->>'Active Status',
      source_row_payload->>'Separated Flag'
    ),
    updated_at = now()
where employment_status is distinct from betty_workforce.normalize_employment_status(
      source_row_payload->>'Active Status',
      source_row_payload->>'Separated Flag'
    );

create or replace function betty_workforce.retire_absent_roster_people()
returns integer
language plpgsql
as $$
declare
  retired integer;
begin
  with current_file as (
    select source_family, max(snapshot_date) as snapshot_date
    from betty_workforce.source_files
    where snapshot_date is not null
      and source_family = any(betty_workforce.workforce_roster_families())
    group by source_family
  )
  update betty_workforce.people p
  set roster_exit_snapshot_date = cf.snapshot_date,
      updated_at = now()
  from betty_workforce.source_files sf
  join current_file cf on cf.source_family = sf.source_family
  where sf.source_file_id = p.source_file_id
    and sf.snapshot_date is distinct from cf.snapshot_date
    and p.roster_exit_snapshot_date is null;
  get diagnostics retired = row_count;

  -- A person who reappears on the current roster (rehire, or a loader that
  -- re-pointed them) is no longer a leaver.
  update betty_workforce.people p
  set roster_exit_snapshot_date = null,
      updated_at = now()
  from betty_workforce.source_files sf
  where sf.source_file_id = p.source_file_id
    and p.roster_exit_snapshot_date is not null
    and sf.source_family = any(betty_workforce.workforce_roster_families())
    and sf.snapshot_date = (
      select max(s2.snapshot_date) from betty_workforce.source_files s2
      where s2.source_family = sf.source_family
    );

  return retired;
end;
$$;

comment on function betty_workforce.retire_absent_roster_people() is
  'Marks roster-family people left on a superseded snapshot as leavers by '
  'setting roster_exit_snapshot_date. Idempotent. Call after every roster '
  'load. See migration 040.';

-- Redefine the view with the membership rule. p.* now also carries
-- roster_exit_snapshot_date (appended last, so create or replace is legal).
create or replace view betty_workforce.people_current as
with current_file as (
  select source_family, max(snapshot_date) as snapshot_date
  from betty_workforce.source_files
  where snapshot_date is not null
    and source_family = any(betty_workforce.workforce_roster_families())
  group by source_family
)
select p.*
from betty_workforce.people p
join betty_workforce.source_files sf
  on sf.source_file_id = p.source_file_id
join current_file cf
  on cf.source_family = sf.source_family
 and cf.snapshot_date = sf.snapshot_date
where p.employment_status is distinct from 'separated'
  and (p.termination_date is null or p.termination_date > sf.snapshot_date);

comment on view betty_workforce.people_current is
  'Current workforce members. A people row is a member iff its source file is '
  'the newest dated snapshot of a roster family (employee_headcount, '
  'contingent_workforce), employment_status <> separated, and '
  'termination_date is null or after that snapshot. Skills/learning-only '
  'stubs and un-retired leavers are excluded. See migrations 035 and 040.';

select betty_workforce.retire_absent_roster_people();
select betty_workforce.refresh_dashboard_analytics_rollups();
