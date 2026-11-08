-- #219: server-side Ask Betty conversation persistence. Sessions previously
-- lived only in localStorage (lib/betty/chat-session-store.ts), pruned at 30
-- days and lost across devices. No FKs (house style); scoping is app-level
-- (no RLS) via actor_identifier, matching journey_notes / rate_limit_windows.

create table if not exists betty_workforce.chat_sessions (
  id               text primary key,          -- keep client ids ('chat_<ts>_<n>') so import is idempotent
  actor_identifier text not null,
  country          text not null,             -- normalised code or 'ALL'
  title            text not null,             -- <= 120 chars
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_opened_at   timestamptz,
  archived_at      timestamptz,               -- set after 180 days inactive; hidden, not deleted
  deleted_at       timestamptz                -- soft delete
);

create index if not exists chat_sessions_owner_idx
  on betty_workforce.chat_sessions (actor_identifier, country, updated_at desc) where deleted_at is null;

create table if not exists betty_workforce.chat_messages (
  id               text primary key,          -- UIMessage.id
  session_id       text not null,
  actor_identifier text not null,             -- denormalised for scope checks
  seq              integer not null,
  role             text not null check (role in ('user','assistant','system')),
  parts            jsonb not null,            -- UIMessage.parts, attachments stored as refs only
  created_at       timestamptz not null default now(),
  unique (session_id, seq)
);

create index if not exists chat_messages_session_idx
  on betty_workforce.chat_messages (session_id, seq);
