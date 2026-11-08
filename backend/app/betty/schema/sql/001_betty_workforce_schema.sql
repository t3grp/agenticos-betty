create schema if not exists betty_workforce;

create extension if not exists pgcrypto;

create table if not exists betty_workforce.source_files (
  source_file_id uuid primary key default gen_random_uuid(),
  source_file_name text not null unique,
  source_family text not null check (source_family in (
    'employee_headcount',
    'contingent_workforce',
    'skills_specialisations',
    'learning_activity'
  )),
  snapshot_date date,
  original_url text,
  file_sha256 text,
  file_size_bytes bigint,
  workbook_sheet_count integer not null default 0,
  raw_row_count integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  ingested_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.raw_workbook_rows (
  raw_row_id uuid primary key default gen_random_uuid(),
  source_file_id uuid not null references betty_workforce.source_files(source_file_id) on delete cascade,
  worksheet_name text not null,
  row_number integer not null,
  source_row_payload jsonb not null,
  row_hash text not null,
  normalized_target text,
  normalization_status text not null default 'pending' check (normalization_status in (
    'pending',
    'normalized',
    'skipped',
    'error'
  )),
  normalization_errors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_file_id, worksheet_name, row_number)
);

create index if not exists raw_workbook_rows_source_file_row_hash_idx
  on betty_workforce.raw_workbook_rows (source_file_id, row_hash);

create table if not exists betty_workforce.org_units (
  org_unit_id uuid primary key default gen_random_uuid(),
  parent_org_unit_id uuid references betty_workforce.org_units(org_unit_id),
  org_unit_type text not null check (org_unit_type in (
    'market',
    'country',
    'business_group',
    'service_group',
    'org_level',
    'supervisory_org',
    'cost_center',
    'other'
  )),
  org_unit_code text,
  org_unit_name text not null,
  market text,
  country_code char(2),
  hierarchy_path text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists org_units_natural_key_uidx
  on betty_workforce.org_units (
    org_unit_type,
    coalesce(org_unit_code, ''),
    org_unit_name,
    coalesce(country_code, '')
  );

create table if not exists betty_workforce.people (
  person_id uuid primary key default gen_random_uuid(),
  enterprise_id text,
  employee_number text,
  people_key text,
  worker_type text not null check (worker_type in ('employee', 'contingent')),
  display_name text,
  email text,
  country_code char(2),
  market text,
  org_unit_id uuid references betty_workforce.org_units(org_unit_id),
  supervisor_enterprise_id text,
  job_title text,
  role_family text,
  career_level text,
  management_level text,
  employment_status text,
  hire_date date,
  termination_date date,
  source_snapshot_date date,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint people_has_matching_key check (
    enterprise_id is not null or employee_number is not null or people_key is not null
  )
);

create unique index if not exists people_enterprise_id_uidx
  on betty_workforce.people (lower(enterprise_id))
  where enterprise_id is not null;

create unique index if not exists people_employee_number_uidx
  on betty_workforce.people (employee_number)
  where employee_number is not null;

create unique index if not exists people_people_key_uidx
  on betty_workforce.people (people_key)
  where people_key is not null;

create index if not exists people_country_idx on betty_workforce.people (country_code);
create index if not exists people_org_unit_idx on betty_workforce.people (org_unit_id);
create index if not exists people_role_family_idx on betty_workforce.people (role_family);

create table if not exists betty_workforce.skills (
  skill_id uuid primary key default gen_random_uuid(),
  skill_name text not null,
  skill_family text,
  skill_cluster text,
  taxonomy_version text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists skills_natural_key_uidx
  on betty_workforce.skills (lower(skill_name), coalesce(taxonomy_version, ''));

create table if not exists betty_workforce.person_skills (
  person_skill_id uuid primary key default gen_random_uuid(),
  person_id uuid not null references betty_workforce.people(person_id) on delete cascade,
  skill_id uuid not null references betty_workforce.skills(skill_id),
  proficiency_level text,
  proficiency_score numeric(5,2),
  source_snapshot_date date not null,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (person_id, skill_id, source_snapshot_date)
);

create table if not exists betty_workforce.specialisations (
  specialisation_id uuid primary key default gen_random_uuid(),
  specialisation_name text not null,
  specialisation_family text,
  taxonomy_version text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists specialisations_natural_key_uidx
  on betty_workforce.specialisations (lower(specialisation_name), coalesce(taxonomy_version, ''));

create table if not exists betty_workforce.person_specialisations (
  person_specialisation_id uuid primary key default gen_random_uuid(),
  person_id uuid not null references betty_workforce.people(person_id) on delete cascade,
  specialisation_id uuid not null references betty_workforce.specialisations(specialisation_id),
  source_snapshot_date date not null,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (person_id, specialisation_id, source_snapshot_date)
);

create table if not exists betty_workforce.courses (
  course_id uuid primary key default gen_random_uuid(),
  course_code text,
  course_title text not null,
  provider text,
  curriculum_area text,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists courses_natural_key_uidx
  on betty_workforce.courses (coalesce(course_code, ''), course_title, coalesce(provider, ''));

create table if not exists betty_workforce.learning_sessions (
  session_id uuid primary key default gen_random_uuid(),
  course_id uuid not null references betty_workforce.courses(course_id),
  session_code text,
  session_title text,
  session_start_date date,
  session_end_date date,
  delivery_mode text,
  country_code char(2),
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists learning_sessions_natural_key_uidx
  on betty_workforce.learning_sessions (
    course_id,
    coalesce(session_code, ''),
    coalesce(session_start_date, date '1900-01-01')
  );

create table if not exists betty_workforce.learning_enrolments (
  enrolment_id uuid primary key default gen_random_uuid(),
  person_id uuid references betty_workforce.people(person_id) on delete set null,
  course_id uuid not null references betty_workforce.courses(course_id),
  session_id uuid references betty_workforce.learning_sessions(session_id),
  transaction_date date,
  enrolment_date date,
  completion_date date,
  completion_status text,
  learning_hours numeric(8,2),
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists learning_enrolments_recommended_uidx
  on betty_workforce.learning_enrolments (
    person_id,
    session_id,
    coalesce(transaction_date, date '1900-01-01'),
    coalesce(completion_status, '')
  );

create index if not exists learning_enrolments_person_idx on betty_workforce.learning_enrolments (person_id);
create index if not exists learning_enrolments_session_idx on betty_workforce.learning_enrolments (session_id);

create table if not exists betty_workforce.data_quality_checks (
  data_quality_check_id uuid primary key default gen_random_uuid(),
  check_name text not null unique,
  severity text not null check (severity in ('info', 'warning', 'error')),
  target_table text not null,
  check_sql text not null,
  description text not null,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.data_quality_findings (
  data_quality_finding_id uuid primary key default gen_random_uuid(),
  data_quality_check_id uuid not null references betty_workforce.data_quality_checks(data_quality_check_id),
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  raw_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  target_table text,
  target_record_id uuid,
  finding_payload jsonb not null,
  detected_at timestamptz not null default now(),
  resolved_at timestamptz
);

insert into betty_workforce.data_quality_checks (
  check_name,
  severity,
  target_table,
  check_sql,
  description
) values
  (
    'duplicate_people',
    'error',
    'people',
    $$select enterprise_id, count(*) from betty_workforce.people where enterprise_id is not null group by enterprise_id having count(*) > 1$$,
    'Detects duplicate canonical people by enterprise_id.'
  ),
  (
    'missing_enterprise_id',
    'warning',
    'people',
    $$select person_id from betty_workforce.people where enterprise_id is null and employee_number is null and people_key is null$$,
    'Detects rows without enterprise_id, employee_number, or people_key fallback.'
  ),
  (
    'unknown_country',
    'warning',
    'people',
    $$select person_id, country_code from betty_workforce.people where country_code is not null and country_code not in ('SG', 'TH', 'MY', 'ID')$$,
    'Detects country values outside the Betty SEA Release 1/2/scaffold set.'
  ),
  (
    'malformed_dates',
    'warning',
    'raw_workbook_rows',
    $$select raw_row_id from betty_workforce.raw_workbook_rows where normalization_errors @> '["malformed_date"]'::jsonb$$,
    'Detects source rows flagged by ingestion as having malformed date fields.'
  ),
  (
    'orphan_enrolments',
    'error',
    'learning_enrolments',
    $$select enrolment_id from betty_workforce.learning_enrolments where person_id is null$$,
    'Detects learning enrolments that could not be matched to a canonical person.'
  )
on conflict (check_name) do update set
  severity = excluded.severity,
  target_table = excluded.target_table,
  check_sql = excluded.check_sql,
  description = excluded.description;
