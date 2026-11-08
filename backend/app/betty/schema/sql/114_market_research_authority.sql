-- #688 additive authority records. COO reservation f5e05030; no live authority is seeded.
begin;
create table if not exists betty_workforce.mi_dataset_authorities (
 id uuid not null,revision integer not null check(revision>0),tenant_key text not null,environment text not null,dataset_identity text not null,database_identity text not null,schema_name text not null check(schema_name='betty_workforce'),single_tenant boolean not null check(single_tenant),authority_ref text not null,digest text not null check(digest ~ '^[a-f0-9]{64}$'),valid_from timestamptz not null,valid_until timestamptz,revoked_at timestamptz,primary key(id,revision),check(valid_until is null or valid_until>valid_from)
);
create table if not exists betty_workforce.mi_dataset_authority_heads (
 authority_id uuid primary key,revision integer not null,foreign key(authority_id,revision) references betty_workforce.mi_dataset_authorities(id,revision)
);
create table if not exists betty_workforce.mi_catalog_authorities (
 id uuid not null,revision integer not null check(revision>0),tenant_key text not null,environment text not null,namespace text not null,version text not null,authority_ref text not null,digest text not null check(digest ~ '^[a-f0-9]{64}$'),valid_from timestamptz not null,valid_until timestamptz,revoked_at timestamptz,primary key(id,revision),check(valid_until is null or valid_until>valid_from)
);
create table if not exists betty_workforce.mi_catalog_authority_heads (
 authority_id uuid primary key,revision integer not null,foreign key(authority_id,revision) references betty_workforce.mi_catalog_authorities(id,revision)
);
create table if not exists betty_workforce.mi_catalog_entities (
 catalog_id uuid not null,catalog_revision integer not null,canonical_id text not null,parent_id text,countries text[] not null,sectors text[] not null,role_families text[] not null,skill_ids text[] not null,primary key(catalog_id,catalog_revision,canonical_id),foreign key(catalog_id,catalog_revision) references betty_workforce.mi_catalog_authorities(id,revision),foreign key(catalog_id,catalog_revision,parent_id) references betty_workforce.mi_catalog_entities(catalog_id,catalog_revision,canonical_id) deferrable initially deferred,check(parent_id is null or parent_id<>canonical_id)
);
create table if not exists betty_workforce.mi_m4_source_bindings (
 id uuid primary key,source_id uuid not null,project_id uuid not null,tenant_key text not null,environment text not null,record_revision integer not null default 1 check(record_revision>0),supersedes uuid references betty_workforce.mi_m4_source_bindings(id),state text not null default 'pending' check(state in ('pending','approved','rejected','revoked')),descriptor jsonb,retention_deleted_at timestamptz,descriptor_hash text not null check(descriptor_hash ~ '^[a-f0-9]{64}$'),snapshot_hash text not null check(snapshot_hash ~ '^[a-f0-9]{64}$'),package_hash text,dataset_authority_id uuid not null,dataset_authority_revision integer not null,dataset_authority_digest text not null,proposed_by text not null,proposed_at timestamptz not null default clock_timestamp(),reviewed_by text,reviewed_at timestamptz,review_reason text,valid_from timestamptz not null,valid_until timestamptz,foreign key(source_id,project_id,tenant_key) references betty_workforce.mi_sources(id,project_id,tenant_key),foreign key(dataset_authority_id,dataset_authority_revision) references betty_workforce.mi_dataset_authorities(id,revision),check(valid_until is null or valid_until>valid_from)
);
create table if not exists betty_workforce.mi_m4_binding_heads (
 source_id uuid primary key references betty_workforce.mi_sources(id),head_revision integer not null check(head_revision>0),binding_id uuid references betty_workforce.mi_m4_source_bindings(id),state text not null check(state in ('approved','revoked'))
);
create table if not exists betty_workforce.mi_version_bindings (
 version_id uuid primary key references betty_workforce.mi_versions(id),binding_id uuid not null references betty_workforce.mi_m4_source_bindings(id),binding_revision integer not null,descriptor_hash text not null,head_revision integer not null,dataset_authority_id uuid not null,dataset_authority_revision integer not null,dataset_authority_digest text not null,snapshot_hash text not null,package_hash text not null,foreign key(dataset_authority_id,dataset_authority_revision) references betty_workforce.mi_dataset_authorities(id,revision)
);
alter table betty_workforce.mi_entity_mappings add column if not exists source_id uuid references betty_workforce.mi_sources(id);
alter table betty_workforce.mi_entity_mappings add column if not exists mapping_key_hash text;
alter table betty_workforce.mi_entity_mappings add column if not exists proposal jsonb;
alter table betty_workforce.mi_entity_mappings add column if not exists proposal_hash text;
alter table betty_workforce.mi_entity_mappings add column if not exists record_revision integer not null default 1;
alter table betty_workforce.mi_entity_mappings add column if not exists decision text not null default 'pending' check(decision in ('pending','approved','rejected','revoked'));
alter table betty_workforce.mi_entity_mappings add column if not exists retention_deleted_at timestamptz;
alter table betty_workforce.mi_entity_mappings add column if not exists proposed_by text;
alter table betty_workforce.mi_entity_mappings add column if not exists proposed_at timestamptz not null default clock_timestamp();
alter table betty_workforce.mi_entity_mappings add column if not exists reviewed_at timestamptz;
alter table betty_workforce.mi_entity_mappings add column if not exists review_reason text;
alter table betty_workforce.mi_entity_mappings add column if not exists supersedes uuid references betty_workforce.mi_entity_mappings(id);
create index if not exists mi_mapping_exact_key_idx on betty_workforce.mi_entity_mappings(project_id,source_id,mapping_key_hash);
create table if not exists betty_workforce.mi_mapping_heads (
 project_id uuid not null references betty_workforce.mi_projects(id),key_hash text not null,head_revision integer not null check(head_revision>0),mapping_id uuid references betty_workforce.mi_entity_mappings(id),state text not null check(state in ('approved','revoked')),primary key(project_id,key_hash)
);
create table if not exists betty_workforce.mi_mapping_evidence (
 mapping_id uuid not null references betty_workforce.mi_entity_mappings(id),source_id uuid not null references betty_workforce.mi_sources(id),version_id uuid not null references betty_workforce.mi_versions(id),version_hash text not null,evidence_revision integer not null,source_revision integer not null,binding_receipt jsonb,observation_receipts jsonb not null,primary key(mapping_id,version_id)
);
create table if not exists betty_workforce.mi_derived_authorities (
 project_id uuid not null references betty_workforce.mi_projects(id),derived_kind text not null,derived_id uuid not null,derived_version integer not null,input_version_id uuid not null references betty_workforce.mi_versions(id),receipts jsonb not null,digest text not null,primary key(project_id,derived_kind,derived_id,derived_version,input_version_id)
);
-- Proposal/evidence and copied authority receipts are immutable; decisions and heads advance separately.
create or replace function betty_workforce.mi_preserve_authority_payload() returns trigger language plpgsql as $$
begin
 if tg_table_name='mi_m4_source_bindings' then
  if (to_jsonb(new)-array['record_revision','state','reviewed_by','reviewed_at','review_reason','descriptor','retention_deleted_at']) is distinct from (to_jsonb(old)-array['record_revision','state','reviewed_by','reviewed_at','review_reason','descriptor','retention_deleted_at']) then raise exception 'M4 binding proposal is immutable';end if;
  if new.descriptor is distinct from old.descriptor and not(new.descriptor is null and new.retention_deleted_at is not null) then raise exception 'M4 binding content is immutable except retention deletion';end if;
 elsif tg_table_name='mi_entity_mappings' then
  if row(new.source_id,new.mapping_key_hash,new.proposal_hash,new.supersedes) is distinct from row(old.source_id,old.mapping_key_hash,old.proposal_hash,old.supersedes) then raise exception 'mapping proposal is immutable';end if;
  if new.proposal is distinct from old.proposal and not(new.proposal is null and new.retention_deleted_at is not null) then raise exception 'mapping content is immutable except retention deletion';end if;
 else
  if to_jsonb(new) is distinct from to_jsonb(old) then raise exception 'authority receipt is immutable';end if;
 end if;
 return new;
end; $$;
do $$declare target text;begin
 foreach target in array array['mi_dataset_authorities','mi_catalog_authorities','mi_catalog_entities','mi_m4_source_bindings','mi_version_bindings','mi_entity_mappings','mi_mapping_evidence','mi_derived_authorities'] loop
  if not exists(select 1 from pg_trigger where tgname='mi_authority_payload_immutable' and tgrelid=to_regclass('betty_workforce.'||target)) then execute format('create trigger mi_authority_payload_immutable before update on betty_workforce.%I for each row execute function betty_workforce.mi_preserve_authority_payload()',target);end if;
 end loop;
end; $$;
-- Catalog membership freezes when its independently provisioned head is published.
create or replace function betty_workforce.mi_freeze_catalog_membership() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
begin
 if exists(select 1 from betty_workforce.mi_catalog_authority_heads where authority_id=new.catalog_id and revision=new.catalog_revision) then raise exception 'published catalog membership requires a new authority revision';end if;
 return new;
end; $$;
do $$begin
 if not exists(select 1 from pg_trigger where tgname='mi_catalog_membership_frozen' and tgrelid='betty_workforce.mi_catalog_entities'::regclass) then create trigger mi_catalog_membership_frozen before insert on betty_workforce.mi_catalog_entities for each row execute function betty_workforce.mi_freeze_catalog_membership();end if;
end; $$;
-- Authority publishers advance own heads, never rewrite approved history. Withhold all material derivatives atomically.
create or replace function betty_workforce.mi_invalidate_authority_head() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
declare versions uuid[];begin
 if tg_table_name='mi_dataset_authority_heads' then
  select array_agg(distinct version_id) into versions from mi_version_bindings where dataset_authority_id=new.authority_id;
 elsif tg_table_name='mi_catalog_authority_heads' then
  select array_agg(distinct e.version_id) into versions from mi_mapping_evidence e join mi_entity_mappings m on m.id=e.mapping_id where m.proposal->'catalog'->>'id'=new.authority_id::text;
 elsif tg_table_name='mi_m4_binding_heads' then
  select array_agg(distinct v.id) into versions from mi_versions v join mi_version_bindings b on b.version_id=v.id where v.source_id=new.source_id;
 else
  select array_agg(distinct e.version_id) into versions from mi_mapping_evidence e join mi_entity_mappings m on m.id=e.mapping_id where m.project_id=new.project_id and m.mapping_key_hash=new.key_hash;
 end if;
 if coalesce(array_length(versions,1),0)=0 then return new;end if;
 update mi_signals set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='signal');
 update mi_change_events set review_state='withdrawn' where id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='event');
 update mi_notifications set state='withdrawn' where event_id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='event');
 update mi_research_answers set status='withdrawn',withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='answer');
 update mi_brief_versions set status='withdrawn',withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where brief_id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='brief');
 update mi_decisions set evidence_invalidated=true where id in(select derived_id from mi_dependencies where input_version_id=any(versions) and derived_kind='decision');
 return new;
end; $$;
do $$declare target text;begin
 foreach target in array array['mi_dataset_authority_heads','mi_catalog_authority_heads','mi_m4_binding_heads','mi_mapping_heads'] loop
  if not exists(select 1 from pg_trigger where tgname='mi_authority_head_invalidation' and tgrelid=to_regclass('betty_workforce.'||target)) then execute format('create trigger mi_authority_head_invalidation after insert or update on betty_workforce.%I for each row execute function betty_workforce.mi_invalidate_authority_head()',target);end if;
 end loop;
end; $$;
-- Locks prevent concurrent revision/revocation; this final deferred check also guards calendar expiry.
create or replace function betty_workforce.mi_assert_authority_deadline() returns trigger language plpgsql set search_path=pg_catalog,betty_workforce as $$
declare deadline text;begin
 deadline:=current_setting('betty.mi_authority_deadline',true);
 if deadline is not null and deadline<>'' and deadline::timestamptz<=clock_timestamp() then raise exception 'research authority expired before commit' using errcode='40001';end if;
 return new;
end; $$;
do $$declare target text;begin
 foreach target in array array['mi_commands','mi_operations','mi_operation_effects','mi_derived_authorities','mi_m4_binding_heads','mi_mapping_heads','mi_research_answers'] loop
  if not exists(select 1 from pg_trigger where tgname='mi_authority_deadline_commit' and tgrelid=to_regclass('betty_workforce.'||target)) then execute format('create constraint trigger mi_authority_deadline_commit after insert or update on betty_workforce.%I deferrable initially deferred for each row execute function betty_workforce.mi_assert_authority_deadline()',target);end if;
 end loop;
end; $$;
commit;
