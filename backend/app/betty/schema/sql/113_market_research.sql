-- #688 continuous market research. Source reservation confirmed by COO; never applies itself.
-- Ledger identity is the full filename/checksum, not the numeric prefix. No legacy data copied.
begin;
create table if not exists betty_workforce.mi_projects (
 id uuid primary key default gen_random_uuid(),tenant_key text not null,name text not null check(length(name) between 1 and 200),country text not null check(country in ('SG','MY','ID','TH')),sector text,question text not null check(length(question) between 1 and 1000),creator_actor text not null,request_key uuid not null,revision integer not null default 1 check(revision>0),created_at timestamptz not null default clock_timestamp(),archived_at timestamptz,unique(id,tenant_key),unique(tenant_key,creator_actor,request_key)
);
create table if not exists betty_workforce.mi_actor_registry (
 tenant_key text not null,actor_identifier text not null,environment text not null check(environment in ('production','test')),verified_auth_reference uuid not null references betty_workforce.auth_sessions(auth_session_id),verified_by text not null,verified_at timestamptz not null default clock_timestamp(),revoked_at timestamptz,primary key(tenant_key,actor_identifier)
);
create table if not exists betty_workforce.mi_project_members (
 project_id uuid not null references betty_workforce.mi_projects(id),actor_identifier text not null,role text not null check(role in ('reader','analyst','reviewer')),revision integer not null default 1 check(revision>0),created_at timestamptz not null default clock_timestamp(),revoked_at timestamptz,primary key(project_id,actor_identifier)
);
create table if not exists betty_workforce.mi_sources (
 id uuid primary key default gen_random_uuid(),tenant_key text not null,project_id uuid not null,label text not null check(length(label) between 1 and 200),adapter text not null check(adapter in ('curated-v1','m4-approved-v1')),country text not null,sector text,proposed_rights jsonb,acquisition_mode text not null default 'upload-only' check(acquisition_mode in ('upload-only','inbox')),enabled boolean not null default true,cadence_minutes integer check(cadence_minutes between 15 and 525600),revision integer not null default 1,policy_revision integer not null default 0,last_successful_at timestamptz,last_successful_revision text,next_due_at timestamptz,created_by text not null,request_key uuid not null,registration_input jsonb not null,created_at timestamptz not null default clock_timestamp(),foreign key(project_id,tenant_key) references betty_workforce.mi_projects(id,tenant_key),unique(id,project_id,tenant_key),unique(project_id,created_by,request_key)
);
alter table betty_workforce.mi_sources add column if not exists last_successful_revision text;
create table if not exists betty_workforce.mi_source_grants (
 id uuid primary key default gen_random_uuid(),source_id uuid not null references betty_workforce.mi_sources(id),policy_revision integer not null check(policy_revision>0),rights jsonb not null check(jsonb_typeof(rights)='object'),granted_by text not null,request_key uuid not null,created_at timestamptz not null default clock_timestamp(),revoked_at timestamptz,unique(source_id,policy_revision),unique(source_id,request_key)
);
create table if not exists betty_workforce.mi_versions (
 id uuid primary key default gen_random_uuid(),source_id uuid not null references betty_workforce.mi_sources(id),external_version text not null check(length(external_version) between 1 and 200),content_hash text not null check(content_hash ~ '^[a-f0-9]{64}$'),locator text not null,published_at timestamptz,observed_at timestamptz not null,imported_at timestamptz not null default clock_timestamp(),review_state text not null default 'pending' check(review_state in ('pending','approved','quarantined','rejected','retracted','expired')),reviewer_actor text,reviewed_at timestamptz,review_reason text,revision integer not null default 1,active boolean not null default true,supersedes uuid,aggregate_safe boolean not null default false,retention_deleted_at timestamptz,unique(source_id,external_version),unique(id,source_id),foreign key(supersedes,source_id) references betty_workforce.mi_versions(id,source_id),check(supersedes is null or supersedes<>id)
);
create table if not exists betty_workforce.mi_observations (
 id uuid primary key default gen_random_uuid(),version_id uuid not null references betty_workforce.mi_versions(id),external_id text not null,logical_observation_id text not null,study_wave_id text,origin_id text not null,entity_id text,kind text not null check(kind in ('qualitative','quantitative')),data jsonb check(data is null or jsonb_typeof(data)='object'),content_hash text not null check(content_hash ~ '^[a-f0-9]{64}$'),retention_deleted_at timestamptz,created_at timestamptz not null default clock_timestamp(),unique(version_id,external_id),check(data is not null or retention_deleted_at is not null)
);
create table if not exists betty_workforce.mi_entity_mappings (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),external_entity_id text not null,canonical_entity_id text,parent_entity_id text,taxonomy_version text not null,country_role text not null check(country_role in ('buyer','headquarters','delivery')),country text,sector text,role_family text,skill_id text,state text not null check(state in ('unresolved','approved','retracted')),valid_from timestamptz not null,valid_until timestamptz,reviewer_actor text,revision integer not null default 1,unique(project_id,external_entity_id,taxonomy_version,country_role,revision)
);
create table if not exists betty_workforce.mi_metric_definitions (
 project_id uuid not null references betty_workforce.mi_projects(id),metric_id text not null,version text not null,definition jsonb not null,created_by text not null,created_at timestamptz not null default clock_timestamp(),primary key(project_id,metric_id,version)
);
create table if not exists betty_workforce.mi_signals (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),stable_key text not null,kind text not null check(kind in ('qualitative','quantitative')),data jsonb,policy_revision integer not null,method_version text not null,created_at timestamptz not null default clock_timestamp(),withdrawn_at timestamptz,unique(project_id,stable_key)
);
create table if not exists betty_workforce.mi_dependencies (
 project_id uuid not null references betty_workforce.mi_projects(id),derived_kind text not null check(derived_kind in ('signal','event','answer','brief','decision','export','notification')),derived_id uuid not null,derived_version integer not null default 1,input_version_id uuid not null references betty_workforce.mi_versions(id),material_role text not null check(material_role in ('support','opposition','baseline','context')),primary key(derived_kind,derived_id,derived_version,input_version_id,material_role)
);
create table if not exists betty_workforce.mi_watchlists (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),owner_actor text not null,audience text not null default 'personal' check(audience in ('personal','project')),name text not null,enabled boolean not null default true,revision integer not null default 1,current_version integer not null default 1,request_key uuid not null,next_due_at timestamptz,created_at timestamptz not null default clock_timestamp(),archived_at timestamptz,unique(project_id,owner_actor,request_key)
);
create table if not exists betty_workforce.mi_watchlist_versions (
 watchlist_id uuid not null references betty_workforce.mi_watchlists(id),version integer not null check(version>0),entity_ids jsonb not null,topics jsonb not null,question text not null,cadence_minutes integer not null check(cadence_minutes between 15 and 525600),threshold jsonb not null,created_at timestamptz not null default clock_timestamp(),primary key(watchlist_id,version)
);
create table if not exists betty_workforce.mi_change_events (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),event_key text not null,event_type text not null check(event_type in ('document-arrival','comparable-change','source-withdrawal')),signal_id uuid references betty_workforce.mi_signals(id),method_version text not null,review_state text not null default 'pending' check(review_state in ('pending','published','rejected','superseded','withdrawn')),revision integer not null default 1,reviewer_actor text,reviewed_at timestamptz,created_at timestamptz not null default clock_timestamp(),unique(project_id,event_key)
);
create table if not exists betty_workforce.mi_notifications (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),watchlist_id uuid not null references betty_workforce.mi_watchlists(id),watchlist_version integer not null,event_id uuid not null references betty_workforce.mi_change_events(id),recipient_actor text not null,state text not null default 'active' check(state in ('active','superseded','withdrawn')),created_at timestamptz not null default clock_timestamp(),read_at timestamptz,dismissed_at timestamptz,unique(recipient_actor,watchlist_id,watchlist_version,event_id),foreign key(watchlist_id,watchlist_version) references betty_workforce.mi_watchlist_versions(watchlist_id,version)
);
create table if not exists betty_workforce.mi_inbox (
 id uuid primary key default gen_random_uuid(),tenant_key text not null,project_id uuid not null,source_id uuid not null,external_version text not null,canonical_hash text not null check(canonical_hash ~ '^[a-f0-9]{64}$'),package jsonb,submitted_by text not null,accepted_at timestamptz not null default clock_timestamp(),consumed_operation_id uuid,retention_deleted_at timestamptz,foreign key(source_id,project_id,tenant_key) references betty_workforce.mi_sources(id,project_id,tenant_key),unique(source_id,external_version),check(package is not null or retention_deleted_at is not null)
);
create table if not exists betty_workforce.mi_operations (
 id uuid primary key default gen_random_uuid(),tenant_key text not null,project_id uuid not null,source_id uuid not null,revision_key text,idempotency_key uuid not null,payload_hash text not null,state text not null check(state in ('accepted','running','ingested-pending-review','no-new-input','import-required','failed','cancelled','unresolved','settled-late')),deadline_at timestamptz not null,created_at timestamptz not null default clock_timestamp(),settled_at timestamptz,error_code text,receipt jsonb,foreign key(source_id,project_id,tenant_key) references betty_workforce.mi_sources(id,project_id,tenant_key),unique(tenant_key,source_id,idempotency_key)
);
create table if not exists betty_workforce.mi_attempts (
 id uuid primary key default gen_random_uuid(),operation_id uuid not null references betty_workforce.mi_operations(id),attempt_number integer not null check(attempt_number>0),fence bigint not null check(fence>0),lease_owner text not null,lease_expires_at timestamptz not null,deadline_at timestamptz not null,status text not null check(status in ('queued','running','completed','failed','cancelled','expired','unknown')),phase text not null,started_at timestamptz not null default clock_timestamp(),finished_at timestamptz,error_code text,unique(operation_id,attempt_number)
);
create table if not exists betty_workforce.mi_source_leases (
 source_id uuid primary key references betty_workforce.mi_sources(id),fence bigint not null check(fence>0),owner text not null,expires_at timestamptz not null
);
create table if not exists betty_workforce.mi_operation_effects (
 operation_id uuid not null references betty_workforce.mi_operations(id),effect_key text not null,attempt_id uuid not null references betty_workforce.mi_attempts(id),fence bigint not null,version_id uuid references betty_workforce.mi_versions(id),event_id uuid references betty_workforce.mi_change_events(id),created_at timestamptz not null default clock_timestamp(),primary key(operation_id,effect_key)
);
create table if not exists betty_workforce.mi_research_answers (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),owner_actor text not null,request_key uuid not null,question text not null,status text not null check(status in ('queued','running','succeeded','partial','failed','unsupported','withdrawn')),data jsonb,run_receipt jsonb not null,verification jsonb,model_provenance jsonb,created_at timestamptz not null default clock_timestamp(),withdrawn_at timestamptz,unique(project_id,owner_actor,request_key)
);
create table if not exists betty_workforce.mi_briefs (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),owner_actor text not null,answer_id uuid not null references betty_workforce.mi_research_answers(id),request_key uuid not null,current_version integer not null default 1,revision integer not null default 1,created_at timestamptz not null default clock_timestamp(),unique(project_id,owner_actor,request_key)
);
create table if not exists betty_workforce.mi_brief_versions (
 brief_id uuid not null references betty_workforce.mi_briefs(id),version integer not null,document jsonb,status text not null check(status in ('draft','published','rejected','superseded','withdrawn')),reviewer_actor text,reviewed_at timestamptz,review_reason text,created_at timestamptz not null default clock_timestamp(),withdrawn_at timestamptz,primary key(brief_id,version)
);
alter table betty_workforce.mi_brief_versions add column if not exists review_reason text;
create table if not exists betty_workforce.mi_decisions (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),brief_id uuid not null references betty_workforce.mi_briefs(id),owner_actor text not null,state text not null check(state in ('investigate','monitor','dismiss','approved')),data jsonb,review_at timestamptz not null,revision integer not null default 1,evidence_invalidated boolean not null default false,request_key uuid not null,created_at timestamptz not null default clock_timestamp(),unique(project_id,owner_actor,request_key)
);
create table if not exists betty_workforce.mi_decision_versions (
 decision_id uuid not null references betty_workforce.mi_decisions(id),revision integer not null,data jsonb,actor_identifier text not null,created_at timestamptz not null default clock_timestamp(),primary key(decision_id,revision)
);
create table if not exists betty_workforce.mi_export_receipts (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),brief_id uuid not null,brief_version integer not null,format text not null check(format in ('markdown','json')),mode text not null check(mode in ('managed','unmanaged')),input_versions jsonb not null,policy_revision integer not null,content_hash text not null check(content_hash ~ '^[a-f0-9]{64}$'),actor_identifier text not null,request_key uuid not null,issued_at timestamptz not null default clock_timestamp(),foreign key(brief_id,brief_version) references betty_workforce.mi_brief_versions(brief_id,version),unique(project_id,actor_identifier,request_key)
);
create table if not exists betty_workforce.mi_audit (
 id uuid primary key default gen_random_uuid(),project_id uuid not null references betty_workforce.mi_projects(id),tenant_key text not null,actor_identifier text not null,action text not null,target_id text,reason_code text,created_at timestamptz not null default clock_timestamp()
);
create table if not exists betty_workforce.mi_commands (
 project_id uuid not null references betty_workforce.mi_projects(id),actor_identifier text not null,request_key uuid not null,payload_hash text not null,result jsonb,created_at timestamptz not null default clock_timestamp(),primary key(project_id,actor_identifier,request_key)
);
-- Immutable identity/content provenance; lifecycle fields may change, evidence may not.
create or replace function betty_workforce.mi_preserve_version_identity() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
begin
 if row(new.source_id,new.external_version,new.content_hash,new.locator,new.published_at,new.observed_at,new.imported_at,new.supersedes) is distinct from row(old.source_id,old.external_version,old.content_hash,old.locator,old.published_at,old.observed_at,old.imported_at,old.supersedes) then raise exception 'market research evidence identity is immutable';end if;
 return new;
end; $$;
create or replace function betty_workforce.mi_preserve_grant_identity() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
begin
 if (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at') then raise exception 'source grants are versioned, not overwritten';end if;
 return new;
end; $$;
create or replace function betty_workforce.mi_preserve_observation() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
begin
 if row(new.version_id,new.external_id,new.logical_observation_id,new.study_wave_id,new.origin_id,new.entity_id,new.kind,new.content_hash) is distinct from row(old.version_id,old.external_id,old.logical_observation_id,old.study_wave_id,old.origin_id,old.entity_id,old.kind,old.content_hash) then raise exception 'observation identity is immutable';end if;
 if new.data is distinct from old.data and not(new.data is null and new.retention_deleted_at is not null) then raise exception 'observation corrections require a new version';end if;
 return new;
end; $$;
do $$begin
 if not exists(select 1 from pg_trigger where tgname='mi_version_immutable' and tgrelid='betty_workforce.mi_versions'::regclass) then create trigger mi_version_immutable before update on betty_workforce.mi_versions for each row execute function betty_workforce.mi_preserve_version_identity();end if;
 if not exists(select 1 from pg_trigger where tgname='mi_grant_immutable' and tgrelid='betty_workforce.mi_source_grants'::regclass) then create trigger mi_grant_immutable before update on betty_workforce.mi_source_grants for each row execute function betty_workforce.mi_preserve_grant_identity();end if;
 if not exists(select 1 from pg_trigger where tgname='mi_observation_immutable' and tgrelid='betty_workforce.mi_observations'::regclass) then create trigger mi_observation_immutable before update on betty_workforce.mi_observations for each row execute function betty_workforce.mi_preserve_observation();end if;
end; $$;
-- Deferrable effect check executes during COMMIT, after arbitrary caller delay, not only before it.
-- Attempt lease expiry is retained when finalization intentionally releases the source lease.
create or replace function betty_workforce.mi_assert_effect_fence() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
declare valid boolean;
begin
 select o.deadline_at>clock_timestamp() and a.deadline_at>clock_timestamp() and a.lease_expires_at>clock_timestamp() and a.fence=new.fence and l.fence=new.fence and l.owner=a.lease_owner and a.status in ('running','completed') and o.state in ('running','ingested-pending-review','no-new-input')
 into valid from betty_workforce.mi_operations o join betty_workforce.mi_attempts a on a.operation_id=o.id join betty_workforce.mi_source_leases l on l.source_id=o.source_id where o.id=new.operation_id and a.id=new.attempt_id;
 if valid is distinct from true then raise exception 'market research operation fence or deadline lost at commit' using errcode='40001';end if;
 return new;
end; $$;
do $$begin
 if not exists(select 1 from pg_trigger where tgname='mi_effect_fence_commit' and tgrelid='betty_workforce.mi_operation_effects'::regclass) then
  create constraint trigger mi_effect_fence_commit after insert or update on betty_workforce.mi_operation_effects deferrable initially deferred for each row execute function betty_workforce.mi_assert_effect_fence();
 end if;
end; $$;
-- Finalization is a separate transaction from ingestion and needs its own deferred guard.
create or replace function betty_workforce.mi_assert_finalization_fence() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
declare valid boolean;
begin
 if new.state not in ('ingested-pending-review','no-new-input','import-required') then return new;end if;
 select o.deadline_at>clock_timestamp() and a.deadline_at>clock_timestamp() and a.lease_expires_at>clock_timestamp() and a.status='completed' and l.fence=a.fence and l.owner=a.lease_owner
 into valid from betty_workforce.mi_operations o join betty_workforce.mi_attempts a on a.operation_id=o.id join betty_workforce.mi_source_leases l on l.source_id=o.source_id where o.id=new.id order by a.attempt_number desc limit 1;
 if valid is distinct from true then raise exception 'market research finalization fence or deadline lost at commit' using errcode='40001';end if;
 return new;
end; $$;
do $$begin
 if not exists(select 1 from pg_trigger where tgname='mi_finalization_fence_commit' and tgrelid='betty_workforce.mi_operations'::regclass) then
  create constraint trigger mi_finalization_fence_commit after update on betty_workforce.mi_operations deferrable initially deferred for each row execute function betty_workforce.mi_assert_finalization_fence();
 end if;
end; $$;
create or replace function betty_workforce.mi_assert_answer_deadline() returns trigger language plpgsql as $$
begin
 if new.status='succeeded' and ((new.run_receipt->>'deadlineAt')::timestamptz>clock_timestamp()) is distinct from true then
  raise exception 'market research answer deadline lost at commit' using errcode='40001';
 end if;
 return new;
end; $$;
do $$begin
 if not exists(select 1 from pg_trigger where tgname='mi_answer_deadline_commit' and tgrelid='betty_workforce.mi_research_answers'::regclass) then
  create constraint trigger mi_answer_deadline_commit after insert or update on betty_workforce.mi_research_answers deferrable initially deferred for each row execute function betty_workforce.mi_assert_answer_deadline();
 end if;
end; $$;
create index if not exists mi_sources_project_idx on betty_workforce.mi_sources(project_id,created_at desc);
create index if not exists mi_versions_source_review_idx on betty_workforce.mi_versions(source_id,review_state,imported_at desc);
create index if not exists mi_observations_logical_idx on betty_workforce.mi_observations(logical_observation_id,study_wave_id,version_id);
create index if not exists mi_dependencies_input_idx on betty_workforce.mi_dependencies(input_version_id,derived_kind,derived_id);
create index if not exists mi_dependencies_project_idx on betty_workforce.mi_dependencies(project_id,derived_kind,derived_id,derived_version);
create index if not exists mi_sources_due_idx on betty_workforce.mi_sources(next_due_at) where enabled;
create index if not exists mi_operations_source_state_idx on betty_workforce.mi_operations(source_id,state,deadline_at);
create index if not exists mi_inbox_unconsumed_idx on betty_workforce.mi_inbox(source_id,accepted_at) where consumed_operation_id is null and retention_deleted_at is null;
create index if not exists mi_notifications_recipient_idx on betty_workforce.mi_notifications(project_id,recipient_actor,created_at desc);
create index if not exists mi_members_actor_idx on betty_workforce.mi_project_members(actor_identifier,project_id) where revoked_at is null;
create index if not exists mi_audit_project_idx on betty_workforce.mi_audit(project_id,created_at desc);
commit;
