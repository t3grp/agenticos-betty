-- Re-assert the 047 people_current view and retire_absent_roster_people().
-- On prod, 040 was re-executed after 047 (partial re-run on 2026-09-26 whose
-- ledger write never landed), restoring the global-latest-snapshot rule. The
-- runner now skips checksum-matched files, so 047 cannot self-heal. Idempotent;
-- bodies are copied verbatim from 047.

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
