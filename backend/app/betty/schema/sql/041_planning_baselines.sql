-- #177: frozen planning baselines shared by M5, M6, exports and Ask Betty.
--
-- A baseline row is immutable: content is addressed by its sha256 content
-- hash, so saving the same content twice is idempotent and conflicting content
-- under one baseline_id is impossible (primary key = hash-derived id, and the
-- repository verifies content_hash on conflict). Activation is a separate
-- append-only log per scope; the active baseline is the latest non-rolled-back
-- entry, so rollback restores an identified prior version without rewriting.
-- No FKs (house style); authorization is rechecked in the app on every read.

create table if not exists betty_workforce.planning_baselines (
  baseline_id text primary key,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  schema_version int not null,
  resolver_version text not null,
  organization_id text not null,
  country text not null,
  sector text not null,
  planning_start date not null,
  planning_end date not null,
  time_grain text not null check (time_grain in ('month', 'quarter', 'fiscal_year')),
  source_versions text[] not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  check (baseline_id = 'pb:' || content_hash),
  check (planning_start < planning_end)
);

create index if not exists planning_baselines_scope_idx
  on betty_workforce.planning_baselines (organization_id, country, sector);

create table if not exists betty_workforce.planning_baseline_activations (
  id bigserial primary key,
  scope_key text not null,
  baseline_id text not null,
  previous_baseline_id text,
  action text not null check (action in ('activate', 'rollback')),
  actor_identifier text not null,
  created_at timestamptz not null default now()
);

create index if not exists planning_baseline_activations_scope_idx
  on betty_workforce.planning_baseline_activations (scope_key, id desc);
