alter table betty_workforce.auth_invites
  add column if not exists environment_scopes text[] not null default array['production']::text[];

alter table betty_workforce.auth_sessions
  add column if not exists environment_scopes text[] not null default array['production']::text[];

create index if not exists auth_invites_environment_scopes_gin_idx
  on betty_workforce.auth_invites using gin (environment_scopes);

create index if not exists auth_sessions_environment_scopes_gin_idx
  on betty_workforce.auth_sessions using gin (environment_scopes);

create or replace view betty_workforce.audit_event_search as
select
  rbac_audit_event_id,
  created_at,
  actor_identifier,
  role_code,
  event_category,
  action_name,
  resource_type,
  resource_identifier,
  requested_country_scope,
  requested_industry_scope,
  requested_feature_scope,
  decision,
  denial_reason,
  entitlement_context,
  request_metadata,
  requested_payload_summary,
  source_trace_id,
  schema_version
from betty_workforce.rbac_audit_events;
