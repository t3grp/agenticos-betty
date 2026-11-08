-- Betty Knowledge Base: general-purpose, multi-source (Notion/file/URL) RAG
-- knowledge base consumed by the Ask Betty agent. Trimmed from Multica's
-- 7-table model to 5 tables: no per-workspace knowledge_connection table
-- (Betty keeps tokens in env vars), no knowledge_binding table (v1 has one
-- consumer, Ask Betty). No FKs (matches 030_market_intelligence.sql house style).

create extension if not exists vector;

create table if not exists betty_workforce.kb_collection (
  collection_id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  enabled boolean not null default true,
  ask_betty_enabled boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.kb_source (
  source_id uuid primary key default gen_random_uuid(),
  collection_id uuid not null,
  kind text not null
    check (kind in ('notion', 'file', 'url')),
  label text not null,
  locator text not null,
  config jsonb not null default '{}',
  status text not null default 'pending'
    check (status in ('pending', 'syncing', 'ready', 'stale', 'failed', 'disabled')),
  refresh_interval_minutes integer,
  high_water_mark timestamptz,
  last_synced_at timestamptz,
  last_sync_attempted_at timestamptz,
  last_error text,
  document_count integer not null default 0,
  chunk_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (collection_id, kind, locator)
);

create table if not exists betty_workforce.kb_document (
  document_id uuid primary key default gen_random_uuid(),
  source_id uuid not null,
  collection_id uuid not null,
  external_id text not null,
  title text,
  stable_url text,
  content_text text not null,
  content_hash text,
  metadata jsonb not null default '{}',
  tombstoned boolean not null default false,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (source_id, external_id)
);

create table if not exists betty_workforce.kb_chunk (
  chunk_id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  collection_id uuid not null,
  chunk_index integer not null,
  text text not null,
  embedding vector(1536),
  tsv tsvector generated always as (to_tsvector('english', text)) stored,
  created_at timestamptz not null default now(),

  unique (document_id, chunk_index)
);

create table if not exists betty_workforce.kb_sync_run (
  sync_run_id uuid primary key default gen_random_uuid(),
  source_id uuid not null,
  status text not null default 'running'
    check (status in ('running', 'succeeded', 'partial', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  documents_seen integer not null default 0,
  documents_upserted integer not null default 0,
  documents_skipped integer not null default 0,
  chunks_written integer not null default 0,
  embed_calls integer not null default 0,
  error text
);

-- Filter / lookup indexes.
create index if not exists kb_source_collection_idx
  on betty_workforce.kb_source (collection_id);
create index if not exists kb_document_source_idx
  on betty_workforce.kb_document (source_id)
  where tombstoned = false;
create index if not exists kb_chunk_document_idx
  on betty_workforce.kb_chunk (document_id);

-- pgvector cosine index (mirrors market_intelligence_embedding_idx).
create index if not exists kb_chunk_embedding_idx
  on betty_workforce.kb_chunk
  using hnsw (embedding vector_cosine_ops);

-- Full-text lexical index over the generated tsvector column.
create index if not exists kb_chunk_tsv_idx
  on betty_workforce.kb_chunk
  using gin (tsv);

create index if not exists kb_sync_run_source_started_idx
  on betty_workforce.kb_sync_run (source_id, started_at desc);
