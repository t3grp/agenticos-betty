-- Repair country-pack provenance whose embedded rowCount disagrees with the
-- batch's own row_count, for every country.
--
-- Why this exists
--
-- activeProvenance() (lib/betty/ingestion/country-section-provenance.ts) will
-- only accept a section whose stored provenance JSON agrees with the row it
-- sits on: provenance.rowCount must equal country_section_batch.row_count,
-- which must in turn equal the number of country_section_row rows. When they
-- disagree it returns null -- silently, with no log -- so the dashboard treats
-- the section as pending even though the rows are sitting in the database.
--
-- Country packs that persist one governed aggregate per section were written
-- with the PRE-aggregation source count embedded in provenance.rowCount while
-- only one row was actually stored, so the two never matched. Every activation
-- of that output reproduced the identical invalid state; re-running ingestion
-- could not fix it. See t3grp/Betty#89 for the full diagnosis, and #82/#83/#120
-- (M3 skills-readiness, learning-capability) and #84 (M5 talent-planning) for
-- the sections it took down.
--
-- The writers are already fixed: persistCountrySectionPlan reconciles the count
-- before it writes (4951dac9), scripts/ops/coolify-activate-country-sections.mjs
-- asserts the two agree before calling a promotion successful, and the Python
-- pack builders embed the persisted count. What remains is the data already
-- activated under the old writers, which no deploy corrects on its own.
--
-- Scope: every country, not a list.
--
-- db/migrations/032_reconcile_th_country_pack_provenance.sql applied exactly
-- this repair with `where country_code = 'TH'`. That is why Thailand's M5 reads
-- today and Singapore's, Malaysia's and Indonesia's do not -- same workbook,
-- same transaction, one country repaired. The invariant is not Thailand's, it
-- is the reader's, so scoping this to another country list would just leave the
-- next one broken. Any row where the two counts disagree is unreadable by
-- definition, so repairing all of them cannot lose a section that works today.
--
-- Safety
--
--   * Idempotent. The WHERE clause matches only rows that still disagree, so a
--     second run is a no-op and cannot overwrite a sourceRowCount it already
--     wrote. The deploy runner applies migrations unconditionally, so this
--     matters.
--   * The pre-aggregation count is preserved as provenance.sourceRowCount
--     rather than discarded -- it is real lineage about the source extract, and
--     activeProvenance() does not read that key.
--   * Guarded on the schema existing. betty_ingestion is created by the root
--     db/migrations set, not this one, so an environment that has only ever run
--     the betty-next migrations no-ops here instead of failing the deploy.
--   * Only rows whose rowCount is a plain integer are touched, so a malformed
--     value fails no cast.
--   * Nothing is deleted and no row_count, checksum or row payload is changed.
--     This edits one key of one JSON column to match a value already in the
--     same row.

do $$
declare
  repaired_batches integer;
  repaired_rows integer;
  still_mismatched integer;
begin
  if to_regclass('betty_ingestion.country_section_batch') is null then
    raise notice '036: betty_ingestion is absent, nothing to reconcile';
    return;
  end if;

  update betty_ingestion.country_section_batch
  set provenance = jsonb_set(
    provenance || jsonb_build_object('sourceRowCount', provenance -> 'rowCount'),
    '{rowCount}',
    to_jsonb(row_count),
    false
  )
  where provenance ->> 'rowCount' ~ '^[0-9]+$'
    and (provenance ->> 'rowCount')::integer <> row_count;

  get diagnostics repaired_batches = row_count;

  -- Row-level provenance travels with each stored row and is cross-checked
  -- against the section manifest by buildCountryPackActivationPlan, so it is
  -- held to the same invariant even though activeProvenance() reads the batch.
  update betty_ingestion.country_section_row section_row
  set row_provenance = jsonb_set(
    section_row.row_provenance || jsonb_build_object(
      'sourceRowCount',
      section_row.row_provenance -> 'rowCount'
    ),
    '{rowCount}',
    to_jsonb(section_batch.row_count),
    false
  )
  from betty_ingestion.country_section_batch section_batch
  where section_batch.country_code = section_row.country_code
    and section_batch.module = section_row.module
    and section_batch.section_scope = section_row.section_scope
    and section_batch.batch_id = section_row.batch_id
    and section_row.row_provenance ->> 'rowCount' ~ '^[0-9]+$'
    and (section_row.row_provenance ->> 'rowCount')::integer <> section_batch.row_count;

  get diagnostics repaired_rows = row_count;

  -- The other half of the invariant, which this migration deliberately does
  -- not touch: activeProvenance() also requires batch.row_count to equal the
  -- number of stored country_section_row rows. Correcting that would mean
  -- changing a row count or deleting rows, which is a different decision from
  -- aligning one JSON key with a value already in its own row. Report it so a
  -- section still reading as pending after this has somewhere to look.
  select count(*)
    into still_mismatched
    from betty_ingestion.country_section_active_batch active
    join betty_ingestion.country_section_batch batch
      on batch.country_code = active.country_code
     and batch.module = active.module
     and batch.section_scope = active.section_scope
     and batch.batch_id = active.active_batch_id
   where batch.row_count <> (
     select count(*)
       from betty_ingestion.country_section_row section_row
      where section_row.country_code = active.country_code
        and section_row.module = active.module
        and section_row.section_scope = active.section_scope
        and section_row.batch_id = active.active_batch_id
   );

  raise notice '036: reconciled % section batches and % rows', repaired_batches, repaired_rows;
  if still_mismatched > 0 then
    raise notice '036: % active sections still have row_count disagreeing with their stored row total and will stay pending', still_mismatched;
  end if;
end
$$;
