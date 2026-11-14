-- DDL-only copy of betty-next migration 071 (table and indexes) and the
-- constraint change from migration 107. No seed rows: each test inserts its own
-- synthetic payloads.
create schema if not exists betty_workforce;

create table if not exists betty_workforce.reference_datasets (
  id            bigserial primary key,
  country_code  text        not null check (country_code ~ '^[A-Z]{2,3}$'),
  sector        text        not null default 'all',
  dataset_key   text        not null check (dataset_key ~ '^m[1-8]\.[a-z0-9-]+$'),
  version       integer     not null check (version > 0),
  payload       jsonb       not null,
  is_estimate   boolean     not null default false,
  source_note   text,
  is_active     boolean     not null default true,
  created_at    timestamptz not null default now(),
  created_by    text        not null default 'migration:071',
  unique (country_code, sector, dataset_key, version)
);

create unique index if not exists reference_datasets_one_active
  on betty_workforce.reference_datasets (country_code, sector, dataset_key)
  where is_active;

create index if not exists reference_datasets_lookup
  on betty_workforce.reference_datasets (dataset_key, country_code, sector)
  where is_active;

begin;

set local lock_timeout = '10s';

alter table betty_workforce.reference_datasets
  drop constraint if exists reference_datasets_dataset_key_check;

alter table betty_workforce.reference_datasets
  add constraint reference_datasets_dataset_key_check
  check (dataset_key ~ '^(m[1-8]|u)\.[a-z0-9-]+$');

commit;
