-- MI knowledge-base seed support (PRD-1352 KB-1 / KB-2 / KB-3).
-- No new tables: reuse betty_workforce.insight_cards and insight_provenance_links.
-- Add stable source keys so the MI seed can upsert idempotently.

-- Plain unique index (Postgres allows multiple NULLs) so ON CONFLICT (source_key)
-- can infer it. Non-MI rows leave source_key NULL and never collide.
alter table betty_workforce.insight_cards
  add column if not exists source_key text;

create unique index if not exists insight_cards_source_key_uidx
  on betty_workforce.insight_cards (source_key);

alter table betty_workforce.insight_provenance_links
  add column if not exists source_key text;

create unique index if not exists insight_provenance_links_source_key_uidx
  on betty_workforce.insight_provenance_links (source_key);
