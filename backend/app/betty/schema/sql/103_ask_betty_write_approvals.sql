-- 103: single use for Ask Betty write approvals (Plan B of the Ask Betty data
-- tools design, section 3.3). One row per approval token the continuation path
-- has spent. The insert is the claim: a second post of the same approval finds
-- the row and runs nothing. Rows are tiny and only ever inserted.
create table if not exists betty_workforce.ask_betty_write_approvals (
  token_id text primary key,
  actor_identifier text not null,
  tool_name text not null,
  used_at timestamptz not null default now()
);

comment on table betty_workforce.ask_betty_write_approvals is
  'Spent Ask Betty write approval tokens (jti). The continuation path inserts before running a write; a conflict means the approval was already used.';
