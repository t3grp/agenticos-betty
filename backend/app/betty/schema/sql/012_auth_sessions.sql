create table if not exists betty_workforce.auth_sessions (
  auth_session_id uuid primary key default gen_random_uuid(),
  session_token_hash text not null unique,
  actor_identifier text not null,
  role_code text not null default 'viewer',
  auth_mode text not null default 'session',
  country_scopes text[] not null default array['SG']::text[],
  industry_scopes text[] not null default array['all']::text[],
  role_family_scopes text[] not null default array['all']::text[],
  feature_scopes text[] not null default array['dashboard', 'release-one-data']::text[],
  field_redaction_policy text not null default 'aggregate_only',
  export_policy text not null default 'disabled',
  issued_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  idle_expires_at timestamptz not null,
  hard_expires_at timestamptz not null,
  revoked_at timestamptz,
  source_invite_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint auth_sessions_role_check check (role_code in ('viewer', 'admin')),
  constraint auth_sessions_auth_mode_check check (auth_mode in ('session')),
  constraint auth_sessions_expiry_check check (hard_expires_at > issued_at)
);

create index if not exists auth_sessions_actor_active_idx
  on betty_workforce.auth_sessions (actor_identifier, revoked_at, hard_expires_at);

create index if not exists auth_sessions_idle_expiry_idx
  on betty_workforce.auth_sessions (idle_expires_at);
