-- 098: DB-backed registry of tables Betty may load (Ask Betty admin intake).
--
-- Seed rows are upserted from lib/betty/intake/table-registry.ts
-- (scripts/seed-intake-registry.ts); runtime rows are added by additive schema
-- changes (phase 3). Protected names are enforced in code, not here.
--
-- Also widens the source_files.source_family check with 'intake' (families
-- from 059 plus 'intake'). Added NOT VALID so a hand-made prod row with an
-- unlisted family cannot fail the deploy; new rows are still checked.

create table if not exists betty_workforce.intake_table_registry (
  table_name text primary key,
  writer_mode text not null,
  natural_key text[] not null default '{}'::text[],
  snapshot_key text[] not null default '{}'::text[],
  provenance_column text,
  activation_blocked_reason text,
  curated_contract text,
  created_by text not null default 'seed',
  created_at timestamptz not null default now(),
  source text not null default 'seed',
  constraint intake_table_registry_writer_mode_check
    check (writer_mode in ('natural-key', 'snapshot-scope', 'contract-only')),
  constraint intake_table_registry_source_check
    check (source in ('seed', 'runtime'))
);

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
    'people_key_crosswalk',
    'intake'
  )) not valid;
