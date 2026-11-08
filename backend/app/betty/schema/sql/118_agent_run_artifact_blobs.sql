-- Bytes of the files an agent run produced. The web app and the separate agent-worker share only
-- Postgres, so the worker writes a deck / Motion story here and the download route reads it back.
-- agent_run_artifacts.storage_ref points at the row as 'pg:<artifact id>'; the metadata row stays the
-- source of truth for filename and mime. Bytes are capped at 25 MB (MAX_AGENT_ARTIFACT_BYTES).
begin;

create table if not exists betty_workforce.agent_run_artifact_blobs (
  artifact_id uuid primary key references betty_workforce.agent_run_artifacts(id) on delete cascade,
  content bytea not null check (octet_length(content) <= 26214400),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint not null check (size_bytes = octet_length(content)),
  created_at timestamptz not null default now()
);

comment on table betty_workforce.agent_run_artifact_blobs is 'File bytes of agent run artifacts (storage_ref pg:<artifact id>); at most 25 MB each, read only through the owning actor''s artifact download.';

commit;
