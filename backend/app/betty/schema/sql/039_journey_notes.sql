-- Phase C: journey notes (spec 2026-09-24-workforce-planner-phase-c-design.md).
--
-- Private per-user notes state for the workforce-planner storyline: where the
-- user is on each of the five moves (journey_note_move_state), and the
-- findings / lever ideas they pin (journey_note_pins). No FKs (house style);
-- scoping is app-level (no RLS in this codebase). Every write bumps
-- state_version (migration 031) for the scope key `notes:<actor>:<country>`.

create table if not exists betty_workforce.journey_note_move_state (
  actor_identifier text not null,
  country text not null,
  move_id text not null check (move_id in ('move-1', 'move-2', 'move-3', 'move-4', 'move-5')),
  status text not null default 'not_started' check (status in ('not_started', 'reviewed', 'open_questions')),
  note text,
  updated_at timestamptz not null default now(),
  primary key (actor_identifier, country, move_id)
);

create table if not exists betty_workforce.journey_note_pins (
  id uuid primary key default gen_random_uuid(),
  actor_identifier text not null,
  country text not null,
  move_id text not null check (move_id in ('move-1', 'move-2', 'move-3', 'move-4', 'move-5')),
  kind text not null check (kind in ('finding', 'lever')),
  lever text check (lever in ('build', 'buy', 'borrow', 'rent', 'bot')),
  title text not null,
  body text,
  rp_key text,
  source text not null check (source in ('user', 'betty-suggested')),
  evidence jsonb not null default '{}',
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check (kind <> 'lever' or lever is not null),
  check (kind <> 'finding' or lever is null)
);

create index if not exists journey_note_pins_owner_idx
  on betty_workforce.journey_note_pins (actor_identifier, country, move_id)
  where removed_at is null;
