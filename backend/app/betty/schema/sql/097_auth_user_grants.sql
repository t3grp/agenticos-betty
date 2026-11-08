-- 097: per-user feature grants managed in workspace settings.
--
-- First scope: 'data-load' (Betty may load data for this user from Ask Betty).
-- A grant is active while revoked_at is null. Not country-scoped. Env admins
-- (BETTY_ADMIN_EMAILS) are seeded by scripts/seed-data-load-grants.ts, because
-- the env is only known at runtime.

create table if not exists betty_workforce.auth_user_grants (
  grant_id uuid primary key default gen_random_uuid(),
  email text not null,
  feature_scope text not null,
  granted_by text not null,
  granted_at timestamptz not null default now(),
  revoked_by text,
  revoked_at timestamptz,
  note text,
  constraint auth_user_grants_email_lower_check check (email = lower(email)),
  constraint auth_user_grants_scope_check check (feature_scope in ('data-load'))
);

-- One active grant per (email, scope); revoked rows are history.
create unique index if not exists auth_user_grants_active_idx
  on betty_workforce.auth_user_grants (email, feature_scope)
  where revoked_at is null;

create index if not exists auth_user_grants_scope_idx
  on betty_workforce.auth_user_grants (feature_scope, granted_at desc);
