create table if not exists betty_workforce.dashboard_profiles (
  dashboard_profile_id uuid primary key default gen_random_uuid(),
  actor_identifier text not null,
  profile_name text not null default 'Executive profile',
  module_id text not null,
  schema_version text not null default 'dashboard-layout-v1',
  layout_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dashboard_profiles_module_check check (
    module_id in ('m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9')
  ),
  constraint dashboard_profiles_payload_object_check check (
    jsonb_typeof(layout_payload) = 'object'
  )
);

create unique index if not exists dashboard_profiles_actor_profile_module_idx
  on betty_workforce.dashboard_profiles (
    actor_identifier,
    profile_name,
    module_id,
    schema_version
  );

create index if not exists dashboard_profiles_actor_updated_idx
  on betty_workforce.dashboard_profiles (actor_identifier, updated_at desc);
