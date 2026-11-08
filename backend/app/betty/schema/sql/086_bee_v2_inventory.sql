alter table betty_ingestion.bee_api_record
  drop constraint if exists bee_api_record_dataset_check;

alter table betty_ingestion.bee_api_record
  add constraint bee_api_record_dataset_check check (dataset in (
    'source_sites', 'sources', 'runs', 'payloads', 'raw_records', 'signals',
    'job_postings', 'job_role_snapshots', 'provenance', 'validation_events',
    'emissions'
  ));

alter table betty_ingestion.bee_api_record
  drop constraint if exists bee_api_record_market_check;

alter table betty_ingestion.bee_api_record
  add constraint bee_api_record_market_check check (market in ('SG', 'TH', 'GLOBAL'));

alter table betty_ingestion.bee_api_sync
  add column if not exists content_revision text
  check (content_revision is null or content_revision ~ '^[0-9a-f]{64}$');

create table if not exists betty_ingestion.bee_api_permission_snapshot (
  singleton boolean primary key default true check (singleton),
  permission_observed_at timestamptz not null,
  permission_revision text not null check (permission_revision ~ '^[0-9a-f]{64}$'),
  source_records jsonb not null check (jsonb_typeof(source_records) = 'array'),
  updated_at timestamptz not null default now()
);
