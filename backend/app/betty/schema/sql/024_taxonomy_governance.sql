create schema if not exists betty_governance;

create table if not exists betty_governance.taxonomy_change_requests (
  taxonomy_change_request_id uuid primary key default gen_random_uuid(),
  taxonomy_type text not null check (
    taxonomy_type in (
      'role_family',
      'skill',
      'skill_role_family_mapping',
      'capability',
      'course_capability'
    )
  ),
  change_type text not null check (
    change_type in ('create', 'update', 'deprecate', 'merge')
  ),
  term_key text not null,
  proposed_term_key text,
  proposed_label text,
  proposed_parent_key text,
  source_taxonomy_version text not null,
  target_taxonomy_version text not null,
  rationale text not null,
  impact_preview jsonb not null default '{}'::jsonb,
  status text not null default 'proposed' check (
    status in ('proposed', 'approved', 'rejected', 'published')
  ),
  proposed_by text not null,
  reviewed_by text,
  review_notes text,
  published_batch_id text,
  proposed_at timestamptz not null default now(),
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    status = 'proposed'
    or reviewed_by is not null
  ),
  check (
    status <> 'published'
    or published_at is not null
  )
);

create index if not exists taxonomy_change_requests_status_idx
  on betty_governance.taxonomy_change_requests (status, taxonomy_type);

create index if not exists taxonomy_change_requests_term_idx
  on betty_governance.taxonomy_change_requests (
    taxonomy_type,
    term_key,
    source_taxonomy_version
  );

create unique index if not exists taxonomy_change_requests_publish_uidx
  on betty_governance.taxonomy_change_requests (
    taxonomy_type,
    term_key,
    target_taxonomy_version
  )
  where status in ('approved', 'published');

create table if not exists betty_governance.taxonomy_change_events (
  taxonomy_change_event_id uuid primary key default gen_random_uuid(),
  taxonomy_change_request_id uuid not null references betty_governance.taxonomy_change_requests(taxonomy_change_request_id) on delete cascade,
  event_type text not null check (
    event_type in ('proposed', 'approved', 'rejected', 'published', 'returned')
  ),
  actor text not null,
  notes text,
  event_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists taxonomy_change_events_request_idx
  on betty_governance.taxonomy_change_events (
    taxonomy_change_request_id,
    created_at desc
  );

create or replace view betty_governance.pending_taxonomy_change_impact as
select
  taxonomy_change_request_id,
  taxonomy_type,
  change_type,
  term_key,
  proposed_term_key,
  proposed_label,
  source_taxonomy_version,
  target_taxonomy_version,
  status,
  coalesce((impact_preview ->> 'affected_records')::int, 0) as affected_records,
  coalesce((impact_preview ->> 'affected_mappings')::int, 0) as affected_mappings,
  coalesce(impact_preview ->> 'risk_level', 'medium') as risk_level,
  proposed_by,
  proposed_at
from betty_governance.taxonomy_change_requests
where status in ('proposed', 'approved');
