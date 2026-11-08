-- Autonomous agent runs. The web app queues a run, the separate agent-worker
-- service claims it, streams events back and registers artifacts; the UI reads
-- them. Both sides coordinate only through these tables.
--
-- entitlement_snapshot freezes the queuing user's BettyRbacSession (role,
-- authMode and entitlement scopes) at enqueue time, signed by the app. The worker
-- runs with exactly that scope and never re-derives it.
begin;

create table if not exists betty_workforce.agent_runs (
  id uuid primary key default gen_random_uuid(),
  actor_identifier text not null check (length(actor_identifier) between 1 and 320),
  entitlement_snapshot jsonb not null check (jsonb_typeof(entitlement_snapshot) = 'object'),
  goal text not null check (length(goal) between 1 and 8000),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'awaiting_approval', 'succeeded', 'failed', 'cancelled')),
  budgets jsonb not null check (jsonb_typeof(budgets) = 'object'),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  turns integer not null default 0 check (turns >= 0),
  attempts integer not null default 0 check (attempts >= 0),
  -- Highest event seq issued for this run; appendEvent bumps it under the row lock.
  last_event_seq integer not null default 0 check (last_event_seq >= 0),
  claimed_by text check (claimed_by is null or length(claimed_by) between 1 and 200),
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  cancel_requested_at timestamptz,
  error text check (error is null or length(error) <= 4000),
  result_summary text check (result_summary is null or length(result_summary) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  -- A claimed run always names its worker; a finished run always has a finish time.
  check (status not in ('running', 'awaiting_approval') or (claimed_by is not null and heartbeat_at is not null)),
  check ((status in ('succeeded', 'failed', 'cancelled')) = (finished_at is not null))
);

-- Claiming scans only queued runs, oldest first.
create index if not exists agent_runs_claim_idx
  on betty_workforce.agent_runs (created_at, id)
  where status = 'queued';
-- Stale-heartbeat reclaim scans only runs a worker is supposed to be holding.
create index if not exists agent_runs_heartbeat_idx
  on betty_workforce.agent_runs (heartbeat_at)
  where status in ('running', 'awaiting_approval');
-- "My runs" listing, and the per-actor active-run cap.
create index if not exists agent_runs_actor_idx
  on betty_workforce.agent_runs (actor_identifier, created_at desc, id);
create index if not exists agent_runs_actor_active_idx
  on betty_workforce.agent_runs (actor_identifier)
  where status in ('queued', 'running', 'awaiting_approval');

create table if not exists betty_workforce.agent_run_events (
  run_id uuid not null references betty_workforce.agent_runs(id) on delete cascade,
  seq integer not null check (seq >= 1),
  type text not null check (length(type) between 1 and 64),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 1000000),
  created_at timestamptz not null default now(),
  primary key (run_id, seq)
);

create table if not exists betty_workforce.agent_run_artifacts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references betty_workforce.agent_runs(id) on delete cascade,
  kind text not null check (kind in ('deck', 'motion-story', 'analysis')),
  filename text not null check (length(filename) between 1 and 200),
  mime text not null check (length(mime) between 1 and 120),
  storage_ref text not null check (length(storage_ref) between 1 and 1000),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  created_at timestamptz not null default now()
);
create index if not exists agent_run_artifacts_run_idx
  on betty_workforce.agent_run_artifacts (run_id, created_at, id);

comment on table betty_workforce.agent_runs is 'Queue and ledger for autonomous agent runs; claimed by the agent-worker service, scoped by the frozen entitlement_snapshot.';
comment on column betty_workforce.agent_runs.entitlement_snapshot is 'Signed snapshot of the queuing user''s BettyRbacSession; the worker never widens it.';
comment on table betty_workforce.agent_run_events is 'Append-only event stream for a run; seq is monotonic per run and polled by the UI.';
comment on table betty_workforce.agent_run_artifacts is 'Files an agent run produced; storage_ref points at the object store, never at raw bytes.';

commit;
