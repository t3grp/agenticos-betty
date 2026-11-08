-- 104_saved_artifacts.sql
-- Artifact Library (docs/superpowers/specs/2026-10-07-artifact-library-design.md).
-- A saved artifact is a frozen export document plus the spec to rebuild it.

begin;

create table if not exists betty_workforce.saved_artifacts (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null,
  kind         text not null check (kind in ('answer', 'module_snapshot')),
  title        text not null check (length(title) between 1 and 300),
  country      text not null,
  sector       text,
  document     jsonb not null,
  source_spec  jsonb not null,
  data_as_of   timestamptz not null,
  parent_id    uuid references betty_workforce.saved_artifacts (id),
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create index if not exists saved_artifacts_owner_created_idx
  on betty_workforce.saved_artifacts (owner_id, created_at desc)
  where deleted_at is null;
create index if not exists saved_artifacts_parent_idx
  on betty_workforce.saved_artifacts (parent_id);

create table if not exists betty_workforce.saved_artifact_shares (
  artifact_id    uuid not null references betty_workforce.saved_artifacts (id) on delete cascade,
  principal_type text not null check (principal_type in ('user', 'workspace')),
  principal_id   text not null,
  created_at     timestamptz not null default now(),
  primary key (artifact_id, principal_type, principal_id),
  check (principal_type <> 'workspace' or principal_id = 'all')
);

create index if not exists saved_artifact_shares_principal_idx
  on betty_workforce.saved_artifact_shares (principal_type, principal_id);

commit;
