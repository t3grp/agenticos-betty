-- 101: Missing data asks fulfilled by data that arrived outside the intake
-- (scripts, backfills, migrations, BEE sync). Additive; status values unchanged.
alter table if exists betty_workforce.data_requests
  add column if not exists auto_fulfilled_at timestamptz,
  add column if not exists auto_fulfilled_evidence jsonb;
comment on column betty_workforce.data_requests.auto_fulfilled_at is
  'Set when the fulfilment check moved the ask to received. Kept on a hand-reopened ask so the check never re-closes it.';
