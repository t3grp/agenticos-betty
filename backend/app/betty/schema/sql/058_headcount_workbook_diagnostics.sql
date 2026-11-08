-- Precomputed aggregate-only headcount workbook diagnostics (field atlas and
-- chart groups), one row per loaded employee_headcount workbook and scope
-- (ALL/ID/MY/SG/TH). Filled by scripts/refresh-headcount-workbook-diagnostics.ts
-- after a headcount workbook is loaded; the dashboard request path only reads
-- it. Additive: new table only. No FKs (house style).

create table if not exists betty_workforce.headcount_workbook_diagnostics (
  source_file_id uuid        not null,
  scope          text        not null check (scope in ('ALL', 'ID', 'MY', 'SG', 'TH')),
  payload        jsonb       not null,
  generated_at   timestamptz not null default now(),
  primary key (source_file_id, scope)
);
