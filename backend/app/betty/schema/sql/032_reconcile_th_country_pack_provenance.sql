-- Thailand country packs store one governed aggregate per section. Preserve
-- the source count separately and align provenance.rowCount with the persisted
-- country_section_row count required by readiness validation.
begin;

update betty_ingestion.country_section_batch
set provenance = jsonb_set(
  provenance || jsonb_build_object('sourceRowCount', provenance->'rowCount'),
  '{rowCount}',
  to_jsonb(row_count),
  false
)
where country_code = 'TH'
  and provenance->>'rowCount' is not null
  and (provenance->>'rowCount')::integer <> row_count;

update betty_ingestion.country_section_row section_row
set row_provenance = jsonb_set(
  section_row.row_provenance || jsonb_build_object(
    'sourceRowCount',
    section_row.row_provenance->'rowCount'
  ),
  '{rowCount}',
  to_jsonb(section_batch.row_count),
  false
)
from betty_ingestion.country_section_batch section_batch
where section_batch.country_code = 'TH'
  and section_batch.country_code = section_row.country_code
  and section_batch.module = section_row.module
  and section_batch.section_scope = section_row.section_scope
  and section_batch.batch_id = section_row.batch_id
  and section_row.row_provenance->>'rowCount' is not null
  and (section_row.row_provenance->>'rowCount')::integer <> section_batch.row_count;

commit;
