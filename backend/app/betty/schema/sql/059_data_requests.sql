-- 048 Missing data requests + client data intake (spec 2026-09-25-missing-data-intake-design)
create table if not exists betty_workforce.data_requests (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text not null,
  module text not null,
  countries text[] not null,
  expected_file text not null,
  kind text not null check (kind in ('document','dataset')),
  target_contract text,
  status text not null default 'open'
    check (status in ('open','processing','needs_review','received','failed','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'document' or target_contract is not null)
);

create table if not exists betty_workforce.data_request_uploads (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references betty_workforce.data_requests(id),
  blob_name text not null,
  file_name text not null,
  size_bytes bigint not null,
  sha256 text not null,
  uploaded_by text not null,
  uploaded_at timestamptz not null default now()
);

create table if not exists betty_workforce.data_intake_jobs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references betty_workforce.data_requests(id),
  upload_id uuid not null references betty_workforce.data_request_uploads(id),
  status text not null default 'queued'
    check (status in ('queued','running','needs_review','activated','rejected','failed')),
  attempt int not null default 1,
  mapping jsonb,
  summary jsonb,
  kb_source_id uuid,
  error text,
  reject_reason text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  reviewed_by text,
  reviewed_at timestamptz
);

create unique index if not exists data_intake_jobs_one_open_per_request
  on betty_workforce.data_intake_jobs (request_id)
  where status in ('queued','running','needs_review');

create index if not exists data_intake_jobs_request_idx
  on betty_workforce.data_intake_jobs (request_id, created_at desc);

create table if not exists betty_workforce.data_intake_staged_rows (
  job_id uuid not null references betty_workforce.data_intake_jobs(id) on delete cascade,
  row_number int not null,
  row jsonb not null,
  primary key (job_id, row_number)
);

create table if not exists betty_workforce.people_key_crosswalk (
  enterprise_id text not null,
  people_key text not null,
  country text not null,
  source_file_id uuid not null references betty_workforce.source_files(source_file_id),
  created_at timestamptz not null default now(),
  primary key (enterprise_id, source_file_id)
);

insert into betty_workforce.data_requests (slug, title, description, module, countries, expected_file, kind, target_contract) values
 ('people-key-crosswalk','People Key crosswalk','Maps each Enterprise ID to its People Key so September headcount can join to M1.','m1','{SG,MY,TH,ID}','One row per employee: Enterprise ID, People Key, country.','dataset','people-key-crosswalk'),
 ('m1-attrition-by-org','Attrition by organisation','Voluntary and involuntary attrition by sup org, Reinvention Partner and management level.','m1','{SG,MY,TH,ID}','Attrition workbook with 3-month voluntary/involuntary counts and headcount.','dataset','m1-attrition'),
 ('m5-fy27-atp','FY27 ATP (confidential)','FY25-FY27 headcount plan by org unit and management level.','m5','{SG,MY,ID}','FY27 ATP dashboard export.','dataset','m5-atp'),
 ('m1-ta-finance-tiles','M1 TA / Finance tiles','Talent acquisition and finance figures behind the M1 tiles.','m1','{SG,MY,TH,ID}','Any TA/Finance report or workbook.','document',null),
 ('m4-employee-reviews','Employee reviews (TH, MY, ID)','Employee review exports for Thailand, Malaysia and Indonesia.','m4','{TH,MY,ID}','Review export per country.','document',null),
 ('workday-extract','Workday data extract','Workday extract for the workforce baseline.','m1','{SG,MY,TH,ID}','Workday report export.','document',null),
 ('m6-m7-strategy','Strategy content (M6/M7)','FY27 strategy on a page, deal and reinvention content.','m7','{SG,MY,TH,ID}','Strategy decks or documents.','document',null),
 ('wr0218-september','September WR0218 confirmation','Confirm the September WR0218 headcount is the published version.','m1','{SG,MY,TH,ID}','WR0218 September export or confirmation note.','document',null)
on conflict (slug) do nothing;

-- Widen the source_family check (from migration 028) to allow the crosswalk family.
alter table if exists betty_workforce.source_files
  drop constraint if exists source_files_source_family_check;

alter table if exists betty_workforce.source_files
  add constraint source_files_source_family_check check (source_family in (
    'employee_headcount',
    'contingent_workforce',
    'skills_specialisations',
    'learning_activity',
    'ddss_demand',
    'atp_hc_fact',
    'm1_oaob_attrition',
    'people_key_crosswalk'
  ));
