create table if not exists betty_workforce.auth_email_codes (
  auth_email_code_id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  status text not null default 'active',
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  request_ip text,
  user_agent text,
  request_metadata jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint auth_email_codes_status_check check (
    status in ('active', 'used', 'expired', 'locked')
  ),
  constraint auth_email_codes_attempts_check check (
    attempt_count >= 0 and max_attempts > 0 and attempt_count <= max_attempts
  )
);

create index if not exists auth_email_codes_email_status_idx
  on betty_workforce.auth_email_codes (lower(email), status, created_at desc);

create index if not exists auth_email_codes_expires_at_idx
  on betty_workforce.auth_email_codes (expires_at);

create index if not exists auth_email_codes_request_ip_created_idx
  on betty_workforce.auth_email_codes (request_ip, created_at desc)
  where request_ip is not null;
