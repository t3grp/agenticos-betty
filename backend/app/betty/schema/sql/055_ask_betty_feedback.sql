-- #223: Ask Betty answer feedback (thumbs up/down). Reasons on a thumbs-down
-- are collected only (decided 2026-09-24): no admin view, and they are never
-- surfaced back to any user other than the one who wrote them. No FKs (house
-- style); scoping is app-level via actor_identifier, matching
-- chat_sessions/chat_messages (#219).

create table if not exists betty_workforce.ask_betty_feedback (
  message_id       text        not null,
  actor_identifier text        not null,
  session_id       text        not null,
  turn_id          text,
  rating           smallint    not null check (rating in (-1, 1)),
  reason           text,                       -- <= 280 chars; thumbs-down only
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (message_id, actor_identifier)
);

create index if not exists ask_betty_feedback_session_idx
  on betty_workforce.ask_betty_feedback (session_id);
