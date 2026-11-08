-- PRD-1363: Provision betty_workforce.market_intelligence (Ask Betty MI KB ingestion).
-- Storage foundation for Tasks 5 (upsert), 7 (embed), 8 (vector search), 9 (retrieval wrapper).
-- One-way sync: Notion is the human source of truth; Betty never writes back.
-- Provenance reuses insight_provenance_links (no new provenance table).

create extension if not exists vector;

create table if not exists betty_workforce.market_intelligence (
  market_intelligence_id uuid primary key default gen_random_uuid(),

  -- Idempotency / source key (unique conflict target for upsert).
  notion_page_id text not null unique,

  -- Human curation / ingestion state (drives retrievability, Task 5).
  ingestion_status text not null default 'New'
    check (ingestion_status in ('New', 'Reviewed', 'Ingested', 'Needs Fix', 'Archived')),
  retrievable boolean not null default false,

  -- Entry Type discriminator (Task 2 / Task 4).
  entry_type text not null
    check (entry_type in ('Aggregate/Benchmark', 'Individual Review', 'Event/News', 'Analyst Synthesis')),

  -- Common identity / scoping.
  company text,
  companies text[] not null default '{}',
  category text,
  region text,
  country_code text,
  title text,
  summary text,
  detail_raw text,
  analyst_take text,
  signal_date date,
  source_url text,
  source_type text,
  confidence text check (confidence is null or confidence in ('High', 'Medium', 'Low')),

  -- Grain-specific typed columns (FR-KB15). Null unless the entry_type uses them.
  metric_name text,
  metric_value numeric,
  metric_unit text,
  metric_basis text,
  sample_size integer,
  currency text,
  period_start date,
  period_end date,
  sentiment text
    check (sentiment is null or sentiment in ('positive', 'neutral', 'negative')),
  rating numeric,
  rating_scale numeric,
  sector_tag text,
  rbac_scope text not null default 'external_all',
  added_by text,
  notion_created_at timestamptz,

  -- Full embed-relevant text (Task 7 composes this).
  content_text text not null,
  content_hash text,

  -- Embedding (Task 7). Azure uses a 1536-dim model; shorter Bedrock vectors
  -- are zero-padded, which preserves cosine similarity.
  embedding vector(1536),

  -- Provenance hook (reuses existing insight_provenance_links via source_key).
  provenance_source_key text,

  -- Audit / tombstone (Task 5 soft-delete).
  tombstoned boolean not null default false,
  tombstoned_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.market_intelligence_sync_state (
  sync_key text primary key,
  high_water_mark timestamptz,
  last_attempted_at timestamptz,
  last_succeeded_at timestamptz,
  last_error text
);

-- Common filter indexes (brief: company, region, entry_type, signal_date).
create index if not exists market_intelligence_company_idx
  on betty_workforce.market_intelligence (company);
create index if not exists market_intelligence_region_idx
  on betty_workforce.market_intelligence (region);
create index if not exists market_intelligence_entry_type_idx
  on betty_workforce.market_intelligence (entry_type);
create index if not exists market_intelligence_signal_date_idx
  on betty_workforce.market_intelligence (signal_date);
create index if not exists market_intelligence_country_idx
  on betty_workforce.market_intelligence (country_code);

-- pgvector cosine index for brute-force + ANN fallback (Task 8).
create index if not exists market_intelligence_embedding_idx
  on betty_workforce.market_intelligence
  using hnsw (embedding vector_cosine_ops);

-- Retrievable filter (Task 5 predicate): only Ingested AND valid AND not tombstoned.
create index if not exists market_intelligence_retrievable_idx
  on betty_workforce.market_intelligence (signal_date desc)
  where ingestion_status = 'Ingested' and retrievable = true and tombstoned = false;
