create table if not exists betty_workforce.auth_invites (
  auth_invite_id uuid primary key default gen_random_uuid(),
  email text not null,
  invite_code_hash text not null,
  role_code text not null default 'viewer',
  actor_identifier text not null,
  country_scopes text[] not null default array['SG']::text[],
  industry_scopes text[] not null default array['all']::text[],
  role_family_scopes text[] not null default array['all']::text[],
  feature_scopes text[] not null default array['dashboard', 'release-one-data']::text[],
  field_redaction_policy text not null default 'aggregate_only',
  export_policy text not null default 'disabled',
  status text not null default 'active',
  expires_at timestamptz,
  issued_by text not null,
  issued_at timestamptz not null default now(),
  revoked_by text,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint auth_invites_role_check check (role_code in ('viewer', 'admin')),
  constraint auth_invites_status_check check (status in ('active', 'revoked', 'used', 'expired'))
);

create index if not exists auth_invites_email_status_idx
  on betty_workforce.auth_invites (lower(email), status);

create index if not exists auth_invites_issued_at_idx
  on betty_workforce.auth_invites (issued_at desc);
