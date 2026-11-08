begin;
create table if not exists betty_workforce.betty_rooms (
  id uuid primary key default gen_random_uuid(), owner_id text not null,
  title text not null check(length(title) between 1 and 120),
  country text not null check(country in ('SG','MY','TH','ID')),
  sector text check(sector in ('hps','mnc','big')), access_fingerprint text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists betty_rooms_owner_idx on betty_workforce.betty_rooms(owner_id,updated_at desc);
create table if not exists betty_workforce.betty_room_runs (
  id uuid primary key default gen_random_uuid(), room_id uuid not null references betty_workforce.betty_rooms(id),
  request_key uuid not null, question text not null check(length(question) between 1 and 2000),
  status text not null default 'queued' check(status in ('queued','running','completed','partial','failed')),
  snapshot jsonb not null default '{"sources":[],"gaps":[],"facts":[]}', error text,
  report_id uuid references betty_workforce.saved_artifacts(id),
  created_at timestamptz not null default now(), completed_at timestamptz,
  unique(room_id,request_key)
);
-- One run per room prevents interleaved specialist transcripts and unbounded duplicate work.
create unique index if not exists betty_room_active_run_idx on betty_workforce.betty_room_runs(room_id) where status in ('queued','running');
create table if not exists betty_workforce.betty_room_messages (
  id uuid primary key default gen_random_uuid(), sequence bigint generated always as identity unique,
  run_id uuid not null references betty_workforce.betty_room_runs(id),
  participant text not null check(participant in ('user','workforce','skills-demand','report','system')),
  content text not null check(length(content) between 1 and 12000),
  created_at timestamptz not null default now(), unique(run_id,participant)
);
create index if not exists betty_room_messages_run_idx on betty_workforce.betty_room_messages(run_id,sequence);
comment on table betty_workforce.betty_rooms is 'Owner membership and immutable scope; Betty participants never expand access.';
comment on column betty_workforce.betty_room_runs.snapshot is 'Frozen accepted source revisions and aggregate facts, preserved across subsequent ingestion.';
commit;
