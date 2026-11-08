-- betty-migrate: no-transaction
-- Issue #641: the Settings data-source listing (GET /api/dashboard/data-sources)
-- counts raw rows per normalization_status and collects the distinct
-- normalized_target of every source file. With no index holding those columns,
-- each count read the raw-row heap, where every row carries its inline JSONB
-- payload (~1.25M rows / 2.6 GB on prod), and the request hit the 15s
-- statement_timeout. All three columns are key columns (not INCLUDE) so B-tree
-- deduplication keeps the index small: a file has only a few distinct
-- (status, target) pairs. The listing then runs as an index-only scan.
--
-- Built online. The first line makes the runner send each chunk below as its
-- own top-level query, outside a transaction (scripts/run-db-migrations.mjs).
-- No chunk takes a lock that blocks reads or writes on raw_workbook_rows.
-- A retry (lock timeout) or a later boot re-runs every chunk from the top.
--
-- The runner's advisory lock serialises runner processes only. Someone running
-- CREATE INDEX CONCURRENTLY by hand is outside it, so chunk 1 checks for a
-- build in progress and chunk 4 re-checks the result. To prebuild before a
-- deploy, run this migration through the runner instead of by hand:
--   BETTY_MIGRATION_FILES=112_raw_workbook_rows_status_summary_idx.sql node scripts/run-db-migrations.mjs
--
-- 1. A same-named index that is invalid or not exactly (source_file_id,
--    normalization_status, normalized_target), plain, non-unique btree:
--    - if another session is still building it (CREATE INDEX CONCURRENTLY
--      shows INVALID until it finishes), do nothing to it and fail with
--      lock_not_available, so the runner backs off and retries;
--    - otherwise it is a leftover of a failed build: rename it out of the way
--      (ALTER INDEX RENAME takes SHARE UPDATE EXCLUSIVE, which does not block
--      reads or writes) for chunk 2 to drop concurrently.
--    A valid index with the right definition is kept.
do $$
declare
  existing record;
  building boolean;
begin
  -- Chunk 2 drops this name even when the canonical index is absent or usable.
  if exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('betty_workforce.raw_workbook_rows_status_summary_idx_stale')
      and i.indrelid <> 'betty_workforce.raw_workbook_rows'::regclass
  ) then
    raise exception 'raw_workbook_rows_status_summary_idx_stale exists on another table; not touching it';
  end if;

  select ic.oid,
         i.indrelid = 'betty_workforce.raw_workbook_rows'::regclass as on_raw_rows,
         i.indisvalid and i.indisready
           and not i.indisunique
           and i.indpred is null and i.indexprs is null
           and am.amname = 'btree'
           and array(
                 select a.attname::text
                 from unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
                 order by k.ord
               ) = array['source_file_id', 'normalization_status', 'normalized_target']
           as usable
    into existing
  from pg_index i
  join pg_class ic on ic.oid = i.indexrelid
  join pg_am am on am.oid = ic.relam
  where ic.oid = to_regclass('betty_workforce.raw_workbook_rows_status_summary_idx');

  if not found then
    return;
  end if;

  -- Index names are unique per schema, so a same-named index on another
  -- table would make CREATE INDEX ... IF NOT EXISTS skip while
  -- raw_workbook_rows stays unindexed. It is not ours to drop: refuse.
  if not existing.on_raw_rows then
    raise exception 'betty_workforce.raw_workbook_rows_status_summary_idx exists on another table (%); not touching it',
      (select i.indrelid::regclass::text from pg_index i where i.indexrelid = existing.oid);
  end if;

  if existing.usable then
    return;
  end if;

  -- A build in progress: reported by the progress view, or another client
  -- session holding the table lock CREATE INDEX CONCURRENTLY holds throughout.
  -- Autovacuum takes the same lock and is ignored; a manual VACUUM/ANALYZE
  -- only costs a retry.
  select exists (
           select 1 from pg_stat_progress_create_index p
           where p.index_relid = existing.oid and p.pid <> pg_backend_pid()
         )
      or exists (
           select 1
           from pg_locks l
           join pg_stat_activity s on s.pid = l.pid
           where l.locktype = 'relation'
             and l.relation in ('betty_workforce.raw_workbook_rows'::regclass, existing.oid)
             and l.mode = 'ShareUpdateExclusiveLock'
             and l.granted
             and l.pid <> pg_backend_pid()
             and s.backend_type = 'client backend'
         )
    into building;

  if building then
    raise exception 'raw_workbook_rows_status_summary_idx is being built by another session; not touching it'
      using errcode = 'lock_not_available';
  end if;

  if to_regclass('betty_workforce.raw_workbook_rows_status_summary_idx_stale') is not null then
    raise exception 'raw_workbook_rows_status_summary_idx_stale still exists; drop it concurrently first';
  end if;
  alter index betty_workforce.raw_workbook_rows_status_summary_idx
    rename to raw_workbook_rows_status_summary_idx_stale;
end
$$;
-- betty-migrate: statement
-- 2. Drop the renamed leftover without blocking reads or writes.
drop index concurrently if exists betty_workforce.raw_workbook_rows_status_summary_idx_stale;
-- betty-migrate: statement
-- 3. Build it without blocking writes; a no-op when chunk 1 kept a valid index.
create index concurrently if not exists raw_workbook_rows_status_summary_idx
  on betty_workforce.raw_workbook_rows (source_file_id, normalization_status, normalized_target);
-- betty-migrate: statement
-- 4. IF NOT EXISTS checks only the name: a build started by someone else
--    between chunks can still leave it INVALID. Fail unless the index is
--    usable, so the runner does not record 112 as applied and the next boot
--    retries it.
do $$
begin
  if not exists (
    select 1
    from pg_index i
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    where ic.oid = to_regclass('betty_workforce.raw_workbook_rows_status_summary_idx')
      and i.indrelid = 'betty_workforce.raw_workbook_rows'::regclass
      and i.indisvalid and i.indisready
      and not i.indisunique
      and i.indpred is null and i.indexprs is null
      and am.amname = 'btree'
      and array(
            select a.attname::text
            from unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
            order by k.ord
          ) = array['source_file_id', 'normalization_status', 'normalized_target']
  ) then
    raise exception 'raw_workbook_rows_status_summary_idx is missing, INVALID, on another table or not the expected definition after the build';
  end if;
end
$$;
