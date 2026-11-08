create table if not exists betty_ingestion.country_section_batch (
  country_code text not null check (country_code in ('SG', 'TH', 'MY', 'ID')),
  module text not null check (module in ('M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7')),
  section_scope text not null,
  batch_id text not null references betty_ingestion.production_batch(batch_id) on delete cascade,
  checksum text not null,
  row_count integer not null check (row_count >= 0),
  derivation_version text not null,
  provenance jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (country_code, module, section_scope, batch_id)
);

create table if not exists betty_ingestion.country_section_row (
  country_code text not null,
  module text not null,
  section_scope text not null,
  batch_id text not null,
  row_key text not null,
  row_payload jsonb not null,
  row_provenance jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (country_code, module, section_scope, batch_id, row_key),
  foreign key (country_code, module, section_scope, batch_id)
    references betty_ingestion.country_section_batch(
      country_code, module, section_scope, batch_id
    ) on delete cascade
);

create table if not exists betty_ingestion.country_section_active_batch (
  country_code text not null,
  module text not null,
  section_scope text not null,
  active_batch_id text not null,
  previous_batch_id text,
  promoted_at timestamptz not null default now(),
  primary key (country_code, module, section_scope),
  foreign key (country_code, module, section_scope, active_batch_id)
    references betty_ingestion.country_section_batch(
      country_code, module, section_scope, batch_id
    ),
  foreign key (country_code, module, section_scope, previous_batch_id)
    references betty_ingestion.country_section_batch(
      country_code, module, section_scope, batch_id
    )
);

create index if not exists country_section_row_active_read_idx
  on betty_ingestion.country_section_row(
    country_code, module, section_scope, batch_id, row_key
  );
