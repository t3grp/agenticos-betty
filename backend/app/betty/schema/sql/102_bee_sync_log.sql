-- Bee daily sync log. bee_raw is written by scripts/bee-to-betty on the OVH
-- VPS; these objects are idempotent so a fresh database has them and the
-- Settings > Bee runs tab can read them.
create schema if not exists bee_raw;

create table if not exists bee_raw.sync_log (
  sync_id bigint generated always as identity primary key,
  synced_at timestamptz not null default now(),
  rows_loaded integer not null,
  duration_ms integer not null,
  source_max_collected_at timestamptz,
  status text not null,
  detail text
);

alter table bee_raw.sync_log
  add column if not exists new_rows integer,
  add column if not exists updated_rows integer;

create table if not exists bee_raw.sync_log_source (
  sync_id bigint not null references bee_raw.sync_log(sync_id) on delete cascade,
  source_name text not null,
  market text not null,
  records integer not null,
  new_records integer not null,
  updated_records integer not null,
  latest_collected_at timestamptz,
  primary key (sync_id, source_name, market)
);
