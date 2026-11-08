-- #109 item 6: stop HNSW post-filtering from silently eating recall.
--
-- The vector query orders by `c.embedding <=> $n limit 20` but its
-- eligibility predicates (d.tombstoned, col.enabled, col.ask_betty_enabled,
-- s.status) live on joined tables, so pgvector's HNSW scan hands back
-- ~ef_search nearest chunks and the joins throw the ineligible ones away
-- afterwards. As tombstoned/disabled rows accumulate, fewer than 20 usable
-- candidates survive. Denormalise eligibility onto kb_chunk as `retrievable`,
-- kept current by triggers on every parent table (so no write path can
-- forget it), and make the HNSW index partial on it so the scan only ever
-- walks eligible chunks.

alter table betty_workforce.kb_chunk
  add column if not exists retrievable boolean not null default false;

create or replace function betty_workforce.kb_chunk_is_retrievable(p_document_id uuid, p_collection_id uuid)
returns boolean
language sql
stable
as $$
  select coalesce((
    select d.tombstoned = false
       and s.status <> 'disabled'
       and col.enabled
       and col.ask_betty_enabled
      from betty_workforce.kb_document d
      join betty_workforce.kb_source s on s.source_id = d.source_id
      join betty_workforce.kb_collection col on col.collection_id = p_collection_id
     where d.document_id = p_document_id
  ), false)
$$;
-- Collection eligibility is judged on the chunk's own collection_id, the
-- same column the previous query joined on and the collection trigger keys by.

-- New chunks inherit eligibility from their document at insert time.
create or replace function betty_workforce.kb_chunk_set_retrievable()
returns trigger
language plpgsql
as $$
begin
  new.retrievable := betty_workforce.kb_chunk_is_retrievable(new.document_id, new.collection_id);
  return new;
end
$$;

drop trigger if exists kb_chunk_set_retrievable on betty_workforce.kb_chunk;
create trigger kb_chunk_set_retrievable
  before insert or update of document_id, collection_id on betty_workforce.kb_chunk
  for each row execute function betty_workforce.kb_chunk_set_retrievable();

-- Parent changes (tombstone, source disable, collection toggles) re-derive
-- the flag for the affected chunks only.
create or replace function betty_workforce.kb_refresh_chunk_retrievable()
returns trigger
language plpgsql
as $$
begin
  if tg_table_name = 'kb_document' then
    update betty_workforce.kb_chunk c
       set retrievable = betty_workforce.kb_chunk_is_retrievable(c.document_id, c.collection_id)
     where c.document_id = new.document_id;
  elsif tg_table_name = 'kb_source' then
    update betty_workforce.kb_chunk c
       set retrievable = betty_workforce.kb_chunk_is_retrievable(c.document_id, c.collection_id)
      from betty_workforce.kb_document d
     where d.document_id = c.document_id
       and d.source_id = new.source_id;
  elsif tg_table_name = 'kb_collection' then
    update betty_workforce.kb_chunk c
       set retrievable = betty_workforce.kb_chunk_is_retrievable(c.document_id, c.collection_id)
     where c.collection_id = new.collection_id;
  end if;
  return null;
end
$$;

drop trigger if exists kb_document_refresh_chunk_retrievable on betty_workforce.kb_document;
create trigger kb_document_refresh_chunk_retrievable
  after update of tombstoned, source_id, collection_id on betty_workforce.kb_document
  for each row
  when (old.tombstoned is distinct from new.tombstoned
        or old.source_id is distinct from new.source_id
        or old.collection_id is distinct from new.collection_id)
  execute function betty_workforce.kb_refresh_chunk_retrievable();

drop trigger if exists kb_source_refresh_chunk_retrievable on betty_workforce.kb_source;
create trigger kb_source_refresh_chunk_retrievable
  after update of status on betty_workforce.kb_source
  for each row
  when ((old.status = 'disabled') is distinct from (new.status = 'disabled'))
  execute function betty_workforce.kb_refresh_chunk_retrievable();

drop trigger if exists kb_collection_refresh_chunk_retrievable on betty_workforce.kb_collection;
create trigger kb_collection_refresh_chunk_retrievable
  after update of enabled, ask_betty_enabled on betty_workforce.kb_collection
  for each row
  when (old.enabled is distinct from new.enabled
        or old.ask_betty_enabled is distinct from new.ask_betty_enabled)
  execute function betty_workforce.kb_refresh_chunk_retrievable();

-- Backfill existing rows.
update betty_workforce.kb_chunk c
   set retrievable = betty_workforce.kb_chunk_is_retrievable(c.document_id, c.collection_id);

-- Rebuild the HNSW index as a partial index over eligible chunks, with the
-- build parameters stated explicitly (pgvector defaults) rather than implied.
drop index if exists betty_workforce.kb_chunk_embedding_idx;
create index if not exists kb_chunk_embedding_retrievable_idx
  on betty_workforce.kb_chunk
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64)
  where retrievable;
