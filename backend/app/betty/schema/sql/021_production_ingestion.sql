create schema if not exists betty_ingestion;

create table if not exists betty_ingestion.production_batch (
  batch_id text primary key,
  schema_version text not null,
  source_system text not null,
  country_scope text not null check (country_scope in ('SEA', 'SG', 'TH', 'MY', 'ID')),
  classification text not null check (classification in ('critical', 'medium', 'public')),
  exported_at timestamptz not null,
  manifest_sha256 text,
  validation_state text not null default 'draft' check (
    validation_state in ('draft', 'quarantined', 'accepted', 'promoted', 'superseded')
  ),
  received_at timestamptz not null default now(),
  accepted_at timestamptz,
  promoted_at timestamptz,
  superseded_at timestamptz,
  manifest_payload jsonb not null
);

create table if not exists betty_ingestion.production_source_file (
  source_file_id text primary key,
  batch_id text not null references betty_ingestion.production_batch(batch_id) on delete cascade,
  file_name text not null,
  domain text not null check (
    domain in (
      'workforce',
      'skills',
      'learning',
      'strategy',
      'market_linkedin',
      'market_sentiment',
      'client_demand'
    )
  ),
  media_type text not null,
  sha256 text not null,
  row_count integer not null default 0 check (row_count >= 0),
  source_owner text not null,
  as_of_date date not null,
  created_at timestamptz not null default now(),
  unique (batch_id, file_name)
);

create table if not exists betty_ingestion.production_validation_issue (
  validation_issue_id bigserial primary key,
  batch_id text not null references betty_ingestion.production_batch(batch_id) on delete cascade,
  file_name text,
  code text not null,
  severity text not null check (severity in ('quarantine', 'review', 'warn')),
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists betty_ingestion.production_load_audit (
  load_audit_id bigserial primary key,
  batch_id text not null references betty_ingestion.production_batch(batch_id) on delete cascade,
  action text not null,
  severity text not null default 'info' check (severity in ('info', 'warn', 'elevated')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists betty_ingestion.production_active_batch (
  country_scope text not null check (country_scope in ('SEA', 'SG', 'TH', 'MY', 'ID')),
  domain text not null,
  active_batch_id text not null references betty_ingestion.production_batch(batch_id),
  previous_batch_id text references betty_ingestion.production_batch(batch_id),
  promoted_at timestamptz not null default now(),
  primary key (country_scope, domain)
);

create index if not exists production_source_file_batch_idx
  on betty_ingestion.production_source_file(batch_id);

create index if not exists production_validation_issue_batch_idx
  on betty_ingestion.production_validation_issue(batch_id, severity);

create index if not exists production_load_audit_batch_idx
  on betty_ingestion.production_load_audit(batch_id, created_at desc);
