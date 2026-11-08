alter table betty_workforce.rbac_audit_events
  add column if not exists event_category text not null default 'admin_action',
  add column if not exists resource_type text not null default 'dashboard',
  add column if not exists resource_identifier text,
  add column if not exists entitlement_context jsonb not null default '{}'::jsonb,
  add column if not exists request_metadata jsonb not null default '{}'::jsonb,
  add column if not exists retention_expires_at timestamptz,
  add column if not exists source_trace_id text,
  add column if not exists schema_version text not null default 'audit-model-v1';

alter table betty_workforce.rbac_audit_events
  drop constraint if exists rbac_audit_events_category_check,
  add constraint rbac_audit_events_category_check check (
    event_category in (
      'login',
      'query',
      'view',
      'export',
      'rbac_change',
      'taxonomy_edit',
      'validation_decision',
      'admin_action',
      'signoff'
    )
  );

alter table betty_workforce.rbac_audit_events
  drop constraint if exists rbac_audit_events_resource_type_check,
  add constraint rbac_audit_events_resource_type_check check (
    length(trim(resource_type)) > 0
  );

create index if not exists rbac_audit_events_actor_date_idx
  on betty_workforce.rbac_audit_events (actor_identifier, created_at desc);

create index if not exists rbac_audit_events_action_date_idx
  on betty_workforce.rbac_audit_events (action_name, created_at desc);

create index if not exists rbac_audit_events_resource_date_idx
  on betty_workforce.rbac_audit_events (
    resource_type,
    resource_identifier,
    created_at desc
  );

create index if not exists rbac_audit_events_decision_date_idx
  on betty_workforce.rbac_audit_events (decision, created_at desc);

create index if not exists rbac_audit_events_entitlement_context_gin_idx
  on betty_workforce.rbac_audit_events using gin (entitlement_context);

create index if not exists rbac_audit_events_request_payload_gin_idx
  on betty_workforce.rbac_audit_events using gin (requested_payload_summary);

create or replace function betty_workforce.prevent_rbac_audit_event_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'rbac_audit_events is append-only; write a compensating event instead';
end;
$$;

drop trigger if exists rbac_audit_events_prevent_update
  on betty_workforce.rbac_audit_events;

create trigger rbac_audit_events_prevent_update
  before update on betty_workforce.rbac_audit_events
  for each row
  execute function betty_workforce.prevent_rbac_audit_event_mutation();

drop trigger if exists rbac_audit_events_prevent_delete
  on betty_workforce.rbac_audit_events;

create trigger rbac_audit_events_prevent_delete
  before delete on betty_workforce.rbac_audit_events
  for each row
  execute function betty_workforce.prevent_rbac_audit_event_mutation();
