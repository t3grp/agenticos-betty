-- Synthetic-test schema for the PG01 aggregates: the m1_* source tables only.
-- Copied unchanged from backend/app/betty/schema/sql/028_m1_oaob_attrition_sources.sql at git commit 2e62259b^.
-- The test creates stub source_files and raw_workbook_rows tables first; this file does not create them.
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
    'm1_oaob_attrition'
  ));

create table if not exists betty_workforce.m1_attrition_retention_fact (
  id bigserial primary key,
  country text not null,
  sup_org_l2 text,
  reinvention_partner text,
  management_level_group text,
  headcount integer,
  voluntary_attrition_3m numeric,
  involuntary_attrition_3m numeric,
  kt_voluntary_attrition_3m numeric,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  sheet_name text not null,
  source_row_number integer not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.m1_oaob_hiring_fact (
  id bigserial primary key,
  country text,
  requisition_number text,
  career_track text,
  management_level text,
  management_level_group text,
  job_profile text,
  job_type text,
  action_reason text,
  candidate_id text,
  gender text,
  step text,
  status text,
  hire_type text,
  application_date date,
  offer_delivery_date date,
  accepted_date date,
  start_date date,
  month text,
  recruiting_requisition_flag text,
  supervisory_org_level_1 text,
  skill text,
  primary_skill text,
  service_group_level_1 text,
  job_family text,
  reinvention_partner text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  sheet_name text not null,
  source_row_number integer not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.m1_oaob_campus_yield (
  id bigserial primary key,
  stage text not null,
  candidates integer,
  yield_rate numeric,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  sheet_name text not null,
  source_row_number integer not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.m1_oaob_market_competitive_offer (
  id bigserial primary key,
  management_level_group text not null,
  hires integer,
  hires_at_market_competitive integer,
  offer_acceptance_rate numeric,
  remarks text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  sheet_name text not null,
  source_row_number integer not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.m1_oaob_cost_per_hire (
  id bigserial primary key,
  cut_type text not null,
  segment text not null,
  hires integer,
  total_cph_spend numeric,
  cost_per_hire numeric,
  currency text not null default 'SGD',
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  sheet_name text not null,
  source_row_number integer not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create index if not exists m1_attrition_country_idx
  on betty_workforce.m1_attrition_retention_fact (country);
create index if not exists m1_attrition_rp_idx
  on betty_workforce.m1_attrition_retention_fact (reinvention_partner);
create index if not exists m1_attrition_mlg_idx
  on betty_workforce.m1_attrition_retention_fact (management_level_group);
create index if not exists m1_attrition_as_of_idx
  on betty_workforce.m1_attrition_retention_fact (as_of_date);

create index if not exists m1_oaob_hiring_country_idx
  on betty_workforce.m1_oaob_hiring_fact (country);
create index if not exists m1_oaob_hiring_rp_idx
  on betty_workforce.m1_oaob_hiring_fact (reinvention_partner);
create index if not exists m1_oaob_hiring_mlg_idx
  on betty_workforce.m1_oaob_hiring_fact (management_level_group);
create index if not exists m1_oaob_hiring_as_of_idx
  on betty_workforce.m1_oaob_hiring_fact (as_of_date);

create index if not exists m1_oaob_campus_as_of_idx
  on betty_workforce.m1_oaob_campus_yield (as_of_date);
create index if not exists m1_oaob_offer_mlg_idx
  on betty_workforce.m1_oaob_market_competitive_offer (management_level_group);
create index if not exists m1_oaob_cost_cut_idx
  on betty_workforce.m1_oaob_cost_per_hire (cut_type, segment);
