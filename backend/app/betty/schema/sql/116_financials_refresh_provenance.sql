-- Additive provenance for #672 refresh runs and issuer outcomes. Migration 115 is
-- unchanged. Existing rows, if any, came from offline fixtures, so they default to
-- 'fixture'; no live SEC fetch has been enabled before this migration.
alter table betty_workforce.fin_refresh_runs
  add column if not exists source_mode text not null default 'fixture'
    check (source_mode in ('fixture', 'live_sec')),
  add column if not exists source_request_count integer not null default 0
    check (source_request_count between 0 and 24);

alter table betty_workforce.fin_source_outcomes
  add column if not exists source_mode text not null default 'fixture'
    check (source_mode in ('fixture', 'live_sec')),
  add column if not exists source_identifier text
    check (source_identifier is null or length(source_identifier) between 1 and 80),
  add column if not exists http_status integer
    check (http_status is null or http_status between 100 and 599),
  add column if not exists attempts integer not null default 0
    check (attempts between 0 and 24),
  add column if not exists source_bytes integer not null default 0
    check (source_bytes between 0 and 16777216);

-- Live transport failures get their own codes; the HTTP status is kept in http_status.
alter table betty_workforce.fin_source_outcomes
  drop constraint if exists fin_source_outcomes_error_code_check;
alter table betty_workforce.fin_source_outcomes
  add constraint fin_source_outcomes_error_code_check check (error_code in (
    'identity_mismatch',
    'invalid_payload',
    'payload_too_large',
    'parser_conflict',
    'unsupported_issuer',
    'persistence_failed',
    'source_http_error',
    'source_network_error',
    'source_deadline',
    'source_attempt_budget',
    'source_unavailable'
  ));
