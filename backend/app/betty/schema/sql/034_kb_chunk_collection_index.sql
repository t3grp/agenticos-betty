-- Add missing index on kb_chunk.collection_id.
-- retrieval.ts's buildCollectionFilter filters kb_chunk by collection_id
-- when a caller passes explicit collectionIds, but 033_knowledge_base.sql
-- (already merged/shipped) never indexed that column. Added as a new
-- migration rather than editing 033 in place.
create index if not exists kb_chunk_collection_idx
  on betty_workforce.kb_chunk (collection_id);
