-- Ask Betty admin-editable instructions addendum. Moved from repo-root
-- db/migrations/033_ask_betty_settings.sql, which nothing applies, so the table
-- never reached prod and Settings > Ask Betty instructions failed with 42P01.
--
-- Exactly one row is permitted. The primary key plus the id check constraint
-- make the single-row invariant a database guarantee, so any future move to
-- per-country instructions has to be a deliberate migration rather than an
-- accidental second row.
--
-- Prod already has the table, created by hand from 033 on 2026-10-03, so both
-- statements must be no-ops there: the constraint is added only when missing,
-- which never alters or locks an existing table that already has it.

create table if not exists betty_workforce.ask_betty_settings (
  id text primary key default 'global',
  instructions_addendum text,
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint ask_betty_settings_single_row_check check (id = 'global')
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'betty_workforce.ask_betty_settings'::regclass
      and conname = 'ask_betty_settings_single_row_check'
  ) then
    alter table betty_workforce.ask_betty_settings
      add constraint ask_betty_settings_single_row_check check (id = 'global');
  end if;
end
$$;
