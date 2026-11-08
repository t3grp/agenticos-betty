create table if not exists betty_ingestion.bee_api_sync (
  sync_id uuid primary key,
  status text not null check (status in ('staging', 'published', 'failed')),
  initiated_by text not null,
  record_count bigint not null default 0 check (record_count >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists betty_ingestion.bee_api_active_sync (
  singleton boolean primary key default true check (singleton),
  active_sync_id uuid references betty_ingestion.bee_api_sync(sync_id),
  requested_sync_id uuid references betty_ingestion.bee_api_sync(sync_id),
  evidence_block_reason text,
  updated_at timestamptz not null default now()
);

insert into betty_ingestion.bee_api_active_sync (singleton)
values (true)
on conflict (singleton) do nothing;

alter table betty_ingestion.bee_api_active_sync
  add column if not exists evidence_block_reason text;

create table if not exists betty_ingestion.bee_api_record (
  sync_id uuid not null references betty_ingestion.bee_api_sync(sync_id) on delete cascade,
  dataset text not null check (dataset in (
    'signals', 'job_postings', 'job_role_snapshots', 'sources', 'runs', 'provenance'
  )),
  market text not null check (market in ('SG', 'TH')),
  source_revision text not null check (source_revision ~ '^[0-9a-f]{64}$'),
  record_key text not null check (record_key ~ '^[0-9a-f]{64}$'),
  record_data jsonb not null check (jsonb_typeof(record_data) = 'object'),
  search_vector tsvector generated always as (
    to_tsvector('simple'::regconfig, record_data::text)
  ) stored,
  imported_at timestamptz not null default now(),
  primary key (sync_id, dataset, market, record_key)
);

create index if not exists bee_api_record_search_idx
  on betty_ingestion.bee_api_record using gin (search_vector);

create index if not exists bee_api_record_scope_idx
  on betty_ingestion.bee_api_record (sync_id, market, dataset);
