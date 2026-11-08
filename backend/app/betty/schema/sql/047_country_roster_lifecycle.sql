-- Country-specific normalized roster lifecycle (#177). Source timestamps,
-- filenames and UUID order do not establish a revision or business approval.
-- Equal-date, different-content sources are ambiguous until governed upstream.
-- Existing identity keys/status semantics from 040 remain authoritative.

create table if not exists betty_workforce.workforce_roster_coverage (
  source_file_id uuid not null references betty_workforce.source_files(source_file_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG','TH','MY','ID')),
  primary key (source_file_id, country_code)
);
comment on table betty_workforce.workforce_roster_coverage is
  'Derived evidence that a source normalized roster rows for a country. Preserved across transfers; not approval or an assertion of an empty-country load.';

create or replace function betty_workforce.roster_payload_country(payload jsonb)
returns text language sql immutable as $$
  select case upper(btrim(coalesce(nullif(payload->>'Country Territory Code',''),
    nullif(payload->>'Country Territory',''), payload->>'Country', '')))
    when 'SG' then 'SG' when 'SINGAPORE' then 'SG'
    when 'TH' then 'TH' when 'THAILAND' then 'TH'
    when 'MY' then 'MY' when 'MALAYSIA' then 'MY'
    when 'ID' then 'ID' when 'INDONESIA' then 'ID' end
$$;

-- Raw-only evidence has no usable identity crosswalk and must never supersede
-- normalized supply (see load-sea-headcount-followup.py). Persist coverage so
-- transferring the last person does not resurrect an older country's roster.
insert into betty_workforce.workforce_roster_coverage (source_file_id,country_code)
select p.source_file_id,p.country_code
from betty_workforce.people p
join betty_workforce.source_files sf using (source_file_id)
where sf.source_family = any(betty_workforce.workforce_roster_families())
  and coalesce(sf.metadata->>'normalizedTarget','') <> 'raw_only'
  and p.country_code in ('SG','TH','MY','ID')
union
select r.source_file_id,betty_workforce.roster_payload_country(r.source_row_payload)::char(2)
from betty_workforce.raw_workbook_rows r
join betty_workforce.source_files sf using (source_file_id)
where sf.source_family = any(betty_workforce.workforce_roster_families())
  and coalesce(sf.metadata->>'normalizedTarget','') <> 'raw_only'
  and r.normalized_target='people' and r.normalization_status='normalized'
  and betty_workforce.roster_payload_country(r.source_row_payload) is not null
on conflict do nothing;

create or replace view betty_workforce.workforce_roster_selection as
with candidates as (
  select c.country_code,sf.source_family,sf.snapshot_date,sf.source_file_id,
    coalesce(nullif(lower(sf.file_sha256),''),'missing:'||sf.source_file_id::text) as version_key,
    max(sf.snapshot_date) over (partition by c.country_code,sf.source_family) as latest_date
  from betty_workforce.workforce_roster_coverage c
  join betty_workforce.source_files sf using (source_file_id)
  where sf.source_family = any(betty_workforce.workforce_roster_families())
    and sf.snapshot_date is not null
    and coalesce(sf.metadata->>'normalizedTarget','') <> 'raw_only'
)
select country_code,source_family,snapshot_date,
  array_agg(source_file_id order by source_file_id) as source_file_ids,
  count(distinct version_key)::integer as source_version_count,
  case when count(distinct version_key)=1 then 'ready' else 'ambiguous' end as selection_state
from candidates where snapshot_date=latest_date
group by country_code,source_family,snapshot_date;
comment on view betty_workforce.workforce_roster_selection is
  'Latest normalized source per country/family. Same-date distinct checksums are ambiguous; duplicate copies of identical content do not create revision precedence.';

create or replace function betty_workforce.guard_roster_person_reassignment()
returns trigger language plpgsql as $$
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
drop trigger if exists guard_roster_person_reassignment on betty_workforce.people;
create trigger guard_roster_person_reassignment
before update of source_file_id,country_code on betty_workforce.people
for each row execute function betty_workforce.guard_roster_person_reassignment();

create or replace function betty_workforce.record_roster_country_coverage()
returns trigger language plpgsql as $$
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
drop trigger if exists record_roster_country_coverage on betty_workforce.people;
create trigger record_roster_country_coverage
after insert or update of source_file_id,country_code on betty_workforce.people
for each row execute function betty_workforce.record_roster_country_coverage();

create or replace function betty_workforce.guard_normalized_roster_source_version()
returns trigger language plpgsql as $$
begin
  if exists (select 1 from betty_workforce.workforce_roster_coverage where source_file_id=old.source_file_id) and
    (old.source_family is distinct from new.source_family or old.snapshot_date is distinct from new.snapshot_date
      or lower(old.file_sha256) is distinct from lower(new.file_sha256)
      or (coalesce(old.metadata->>'normalizedTarget','') <> 'raw_only' and new.metadata->>'normalizedTarget'='raw_only')) then
    raise exception 'Normalized roster source version is immutable; register a distinct source for a revision' using errcode='23514';
  end if;
  return new;
end $$;
drop trigger if exists guard_normalized_roster_source_version on betty_workforce.source_files;
create trigger guard_normalized_roster_source_version
before update of source_family,snapshot_date,file_sha256,metadata on betty_workforce.source_files
for each row execute function betty_workforce.guard_normalized_roster_source_version();

create or replace view betty_workforce.people_current as
select p.* from betty_workforce.people p
join betty_workforce.workforce_roster_selection selected
  on selected.country_code=p.country_code and p.source_file_id=any(selected.source_file_ids)
where selected.selection_state='ready'
  and p.employment_status is distinct from 'separated'
  and (p.termination_date is null or p.termination_date > selected.snapshot_date);
comment on view betty_workforce.people_current is
  'Current normalized roster members selected independently per country/family. Same-date distinct versions are unavailable; see workforce_roster_selection and migration 047.';

create or replace function betty_workforce.retire_absent_roster_people()
returns integer language plpgsql as $$
declare retired integer;
begin
  update betty_workforce.people p
  set roster_exit_snapshot_date=selected.snapshot_date,updated_at=now()
  from betty_workforce.source_files sf,betty_workforce.workforce_roster_selection selected
  where sf.source_file_id=p.source_file_id and selected.source_family=sf.source_family
    and selected.country_code=p.country_code and selected.selection_state='ready'
    and not(p.source_file_id=any(selected.source_file_ids))
    and sf.snapshot_date <= selected.snapshot_date
    and (p.roster_exit_snapshot_date is null or not exists (
      -- 040 may have inferred an exit from another country or a raw-only file.
      -- Preserve an existing exit only when this country's normalized sources
      -- substantiate that inference; otherwise use the selected country date.
      select 1 from betty_workforce.workforce_roster_coverage exit_country
      join betty_workforce.source_files exit_source using (source_file_id)
      where exit_country.country_code=p.country_code and exit_source.source_family=sf.source_family
        and exit_source.snapshot_date=p.roster_exit_snapshot_date
        and exit_source.snapshot_date > sf.snapshot_date
        and exit_source.snapshot_date <= selected.snapshot_date
        and coalesce(exit_source.metadata->>'normalizedTarget','') <> 'raw_only'
    ));
  get diagnostics retired=row_count;
  update betty_workforce.people p set roster_exit_snapshot_date=null,updated_at=now()
  from betty_workforce.workforce_roster_selection selected
  where selected.country_code=p.country_code and selected.selection_state='ready'
    and p.source_file_id=any(selected.source_file_ids) and p.roster_exit_snapshot_date is not null;
  return retired;
end $$;
comment on function betty_workforce.retire_absent_roster_people() is
  'Infers exits only within the same country and roster family after an unambiguous normalized refresh; idempotent and does not invent termination dates. See migration 047.';

select betty_workforce.retire_absent_roster_people();
select betty_workforce.refresh_dashboard_analytics_rollups();
