-- country_section_row_active_read_idx (created by the legacy root
-- db/migrations/030_country_section_activation.sql, which this runner never
-- applies) indexes exactly the primary key columns
-- (country_code, module, section_scope, batch_id, row_key), so every
-- section-activation load maintained the same b-tree twice.
-- Guarded: the table only exists in environments bootstrapped from the legacy
-- folder, and the index is only dropped while it still duplicates the PK.
-- Plain DROP INDEX (not CONCURRENTLY): the runner executes a file in one
-- implicit transaction, where CONCURRENTLY is not allowed.
do $$
begin
  if to_regclass('betty_ingestion.country_section_row') is not null
     and exists (
       select 1 from pg_indexes
        where schemaname = 'betty_ingestion'
          and tablename = 'country_section_row'
          and indexname = 'country_section_row_active_read_idx'
          and indexdef like '%(country_code, module, section_scope, batch_id, row_key)'
     ) then
    drop index betty_ingestion.country_section_row_active_read_idx;
  end if;
end
$$;
