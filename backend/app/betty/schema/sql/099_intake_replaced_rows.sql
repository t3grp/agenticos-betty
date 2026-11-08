-- 099: Ask Betty admin intake, rows replaced by a chat load (for undo).
--
-- When a chat load replaces live rows of the same snapshot, the old rows are
-- copied here as jsonb in the same transaction, so "undo" can put them back
-- exactly (ids and provenance included), whatever loaded them first. Rows are
-- purged when the load is undone. Additive: a new table nothing else reads.

create table if not exists betty_workforce.data_intake_replaced_rows (
  id bigserial primary key,
  job_id uuid not null,
  table_name text not null,
  row_data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists data_intake_replaced_rows_job_idx
  on betty_workforce.data_intake_replaced_rows (job_id);
