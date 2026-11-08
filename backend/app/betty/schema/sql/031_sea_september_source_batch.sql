create table if not exists betty_workforce.contingent_assignments (
  contingent_assignment_id uuid primary key default gen_random_uuid(),
  assignment_id text not null,
  snapshot_date date not null,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  status text not null,
  start_date date,
  current_end_date date,
  job_title text,
  role_family text,
  service_group text,
  org_unit text,
  client_name text,
  project_name text,
  supplier text,
  person_id uuid references betty_workforce.people(person_id) on delete set null,
  identity_status text not null check (identity_status in ('matched', 'unmatched', 'ambiguous', 'missing')),
  source_file_id uuid not null references betty_workforce.source_files(source_file_id) on delete cascade,
  source_row_id uuid not null references betty_workforce.raw_workbook_rows(raw_row_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, snapshot_date)
);

create index if not exists contingent_assignments_country_idx
  on betty_workforce.contingent_assignments (country_code);

create index if not exists contingent_assignments_person_idx
  on betty_workforce.contingent_assignments (person_id)
  where person_id is not null;

create index if not exists contingent_assignments_snapshot_idx
  on betty_workforce.contingent_assignments (snapshot_date);

alter table betty_ingestion.production_source_file
  add column if not exists adapter text,
  add column if not exists disposition text,
  add column if not exists outcome text,
  add column if not exists deferred_reason text;

comment on table betty_workforce.contingent_assignments is
  'Restricted-identity contingent assignments at assignment and snapshot grain.';
