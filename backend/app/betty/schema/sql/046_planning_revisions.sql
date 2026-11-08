-- #179/#182: immutable planning revisions, frozen review packages and atomic M8 proposals.
-- Scope is checked in the service and every repository query. No external work is executed.
create table if not exists betty_workforce.planning_plans (
  plan_id text primary key,
  organization_id text not null,
  country text not null check (country in ('SG','TH','MY','ID')),
  sector text not null check (sector in ('all','hps','mnc','big')),
  version integer not null check (version > 0),
  content jsonb not null,
  updated_at timestamptz not null,
  check (content->>'planId' = plan_id),
  check ((content->>'version')::integer = version),
  check (content->'scope'->>'organizationId' = organization_id),
  check (content->'scope'->>'country' = country),
  check (content->'scope'->>'sector' = sector)
);
create index if not exists planning_plans_scope_idx
  on betty_workforce.planning_plans (organization_id,country,sector,updated_at desc);

create table if not exists betty_workforce.planning_revisions (
  revision_id text primary key,
  organization_id text not null,
  plan_id text not null,
  scenario_id text not null,
  revision_number integer not null check (revision_number > 0),
  baseline_id text not null,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (organization_id,plan_id,revision_number),
  check (content->>'revisionId' = revision_id),
  check (content->>'planId' = plan_id),
  check (content->>'scenarioId' = scenario_id),
  check (content->>'baselineId' = baseline_id),
  check (content->>'contentHash' = content_hash),
  check (content->'scope'->>'organizationId' = organization_id)
);
create index if not exists planning_revisions_plan_idx
  on betty_workforce.planning_revisions (organization_id,plan_id,revision_number);

create table if not exists betty_workforce.planning_reviews (
  review_id text primary key,
  organization_id text not null,
  plan_id text not null,
  revision_id text not null,
  package_hash text not null check (package_hash ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('pending','approved','rejected','invalidated','withdrawn')),
  submitted_at timestamptz not null,
  content jsonb not null,
  check (content->>'reviewId' = review_id),
  check (content->>'planId' = plan_id),
  check (content->>'revisionId' = revision_id),
  check (content->>'packageHash' = package_hash),
  check (content->>'status' = status)
);
create index if not exists planning_reviews_plan_idx
  on betty_workforce.planning_reviews (organization_id,plan_id,submitted_at);
create unique index if not exists planning_one_pending_review_idx
  on betty_workforce.planning_reviews (organization_id,plan_id) where status='pending';

create table if not exists betty_workforce.planning_operations (
  organization_id text not null,
  actor_id text not null,
  operation_id text not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  primary key (organization_id,actor_id,operation_id)
);
create table if not exists betty_workforce.planning_audit_events (
  event_id text primary key,
  organization_id text not null,
  plan_id text not null,
  content jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists planning_audit_plan_idx
  on betty_workforce.planning_audit_events (organization_id,plan_id,created_at);

create table if not exists betty_workforce.planning_action_proposals (
  proposal_id text primary key,
  organization_id text not null,
  plan_id text not null,
  approved_revision_id text not null,
  review_id text not null,
  country text not null,
  sector text not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  check (content->>'proposalId' = proposal_id),
  check (content->>'planId' = plan_id),
  check (content->>'approvedRevisionId' = approved_revision_id),
  check (content->>'reviewId' = review_id),
  check (content->>'status' = 'proposed'),
  check (content->'scope'->>'organizationId' = organization_id),
  check (content->'scope'->>'country' = country),
  check (content->'scope'->>'sector' = sector)
);
create unique index if not exists planning_action_manifest_key_idx
  on betty_workforce.planning_action_proposals (organization_id,review_id,(content->>'key'));
create index if not exists planning_action_proposals_scope_idx
  on betty_workforce.planning_action_proposals (organization_id,country,sector);

-- M8 reads the proposal rows in this database. A materialized outbox receipt
-- and its complete proposal-ID set commit with the approved plan revision.
create table if not exists betty_workforce.planning_action_outbox (
  handoff_id text primary key,
  organization_id text not null,
  plan_id text not null,
  review_id text not null,
  approved_revision_id text not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (organization_id,review_id),
  unique (organization_id,approved_revision_id),
  check (content->>'status' = 'materialized')
);

create or replace function betty_workforce.reject_planning_immutable_change()
returns trigger language plpgsql as $$
begin
  raise exception 'Planning history is immutable; append a new revision';
end;
$$;

drop trigger if exists planning_revision_immutable on betty_workforce.planning_revisions;
create trigger planning_revision_immutable before update or delete on betty_workforce.planning_revisions
  for each row execute function betty_workforce.reject_planning_immutable_change();
drop trigger if exists planning_operation_immutable on betty_workforce.planning_operations;
create trigger planning_operation_immutable before update or delete on betty_workforce.planning_operations
  for each row execute function betty_workforce.reject_planning_immutable_change();
drop trigger if exists planning_audit_immutable on betty_workforce.planning_audit_events;
create trigger planning_audit_immutable before update or delete on betty_workforce.planning_audit_events
  for each row execute function betty_workforce.reject_planning_immutable_change();
drop trigger if exists planning_outbox_immutable on betty_workforce.planning_action_outbox;
create trigger planning_outbox_immutable before update or delete on betty_workforce.planning_action_outbox
  for each row execute function betty_workforce.reject_planning_immutable_change();

create or replace function betty_workforce.protect_planning_review_package()
returns trigger language plpgsql as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Planning review history cannot be deleted';
  end if;
  if (old.content - array['status','decidedBy','decidedAt','reason'])
     is distinct from (new.content - array['status','decidedBy','decidedAt','reason'])
     or old.organization_id is distinct from new.organization_id
     or old.plan_id is distinct from new.plan_id
     or old.revision_id is distinct from new.revision_id
     or old.package_hash is distinct from new.package_hash then
    raise exception 'A submitted planning review package is immutable';
  end if;
  if old.status <> 'pending' and new.content is distinct from old.content then
    raise exception 'A completed planning review decision is immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists planning_review_package_immutable on betty_workforce.planning_reviews;
create trigger planning_review_package_immutable before update or delete on betty_workforce.planning_reviews
  for each row execute function betty_workforce.protect_planning_review_package();
