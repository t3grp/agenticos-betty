create schema if not exists betty_workforce;

create table if not exists betty_workforce.data_room_assets (
  data_room_asset_id uuid primary key default gen_random_uuid(),
  source_family text not null,
  folder_path text not null,
  file_name text not null,
  country_scope text,
  snapshot_date date,
  fiscal_year text,
  version_label text not null default 'v1',
  owner_name text,
  sensitivity_class text not null default 'restricted',
  source_hash text,
  supersedes_asset_id uuid references betty_workforce.data_room_assets(data_room_asset_id),
  duplicate_status text not null default 'candidate',
  access_group text not null default 'betty-release1-approved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source_payload jsonb not null default '{}'::jsonb,
  constraint data_room_assets_sensitivity_check check (
    sensitivity_class in (
      'non_sensitive',
      'personal_data',
      'sensitive_personal_data',
      'restricted',
      'excluded',
      'compensation_payroll_excluded'
    )
  )
);

alter table betty_workforce.source_files
  add column if not exists data_room_asset_id uuid references betty_workforce.data_room_assets(data_room_asset_id);

create table if not exists betty_workforce.data_classifications (
  data_classification_id uuid primary key default gen_random_uuid(),
  target_schema text not null default 'betty_workforce',
  target_table text not null,
  target_column text,
  source_family text,
  classification text not null,
  field_redaction_policy text not null default 'default_deny',
  allowed_roles text[] not null default array[]::text[],
  export_policy text not null default 'omit',
  prompt_policy text not null default 'omit_from_agent_context',
  retention_policy text not null default 'project_default',
  rationale text not null,
  created_at timestamptz not null default now(),
  constraint data_classifications_class_check check (
    classification in (
      'non_sensitive',
      'personal_data',
      'sensitive_personal_data',
      'restricted',
      'excluded',
      'compensation_payroll_excluded'
    )
  )
);

create table if not exists betty_workforce.rbac_roles (
  rbac_role_id uuid primary key default gen_random_uuid(),
  role_code text not null unique,
  role_name text not null,
  persona_group text not null,
  can_export boolean not null default false,
  can_review_market_signals boolean not null default false,
  can_review_workforce_data boolean not null default false,
  can_administer boolean not null default false,
  field_redaction_policy text not null default 'aggregate_only',
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.rbac_scope_grants (
  rbac_scope_grant_id uuid primary key default gen_random_uuid(),
  rbac_role_id uuid not null references betty_workforce.rbac_roles(rbac_role_id) on delete cascade,
  country_scope text not null default 'SG',
  industry_scope text not null default 'all',
  role_family_scope text not null default 'all',
  feature_scope text not null default 'dashboard',
  row_filter_expression text,
  field_redaction_policy text not null default 'aggregate_only',
  export_policy text not null default 'disabled',
  agent_context_policy text not null default 'same_as_dashboard',
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.rbac_audit_events (
  rbac_audit_event_id uuid primary key default gen_random_uuid(),
  actor_identifier text not null,
  role_code text,
  action_name text not null,
  requested_country_scope text,
  requested_industry_scope text,
  requested_feature_scope text,
  decision text not null,
  denial_reason text,
  requested_payload_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint rbac_audit_events_decision_check check (decision in ('allow', 'deny', 'redact'))
);

create table if not exists betty_workforce.world_tomorrow_requirement_sets (
  requirement_set_id uuid primary key default gen_random_uuid(),
  requirement_set_name text not null,
  source_type text not null,
  country_scope text not null default 'SG',
  industry_group text,
  business_group text,
  account_name text,
  role_family text,
  time_horizon text not null,
  methodology_status text not null default 'tbc',
  owner_name text,
  version_label text not null default 'v1',
  source_asset_id uuid references betty_workforce.data_room_assets(data_room_asset_id),
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint world_requirement_source_type_check check (
    source_type in ('future_requirement', 'account_plan', 'strategy_paper', 'market_signal', 'human_input')
  )
);

create table if not exists betty_workforce.world_tomorrow_skill_requirements (
  skill_requirement_id uuid primary key default gen_random_uuid(),
  requirement_set_id uuid not null references betty_workforce.world_tomorrow_requirement_sets(requirement_set_id) on delete cascade,
  skill_id uuid references betty_workforce.skills(skill_id),
  skill_name text not null,
  target_proficiency_level text,
  target_headcount numeric,
  priority_level text not null default 'important',
  requirement_confidence text not null default 'medium',
  current_skills_comparison_key text,
  assumption_status text not null default 'tbc',
  evidence_summary text,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.action_planning_scenarios (
  action_planning_scenario_id uuid primary key default gen_random_uuid(),
  scenario_name text not null,
  originating_gap_type text not null,
  country_scope text not null default 'SG',
  industry_scope text not null default 'all',
  skill_requirement_id uuid references betty_workforce.world_tomorrow_skill_requirements(skill_requirement_id),
  skill_id uuid references betty_workforce.skills(skill_id),
  build_count numeric,
  buy_count numeric,
  borrow_count numeric,
  rent_count numeric,
  recommendation text not null,
  assumptions jsonb not null default '{}'::jsonb,
  reviewer_status text not null default 'draft',
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.insight_cards (
  insight_card_id uuid primary key default gen_random_uuid(),
  module_name text not null,
  headline text not null,
  evidence_summary text not null,
  recommended_action text not null,
  confidence_label text not null default 'medium',
  severity_score numeric not null default 0.5,
  country_scope text not null default 'SG',
  industry_scope text not null default 'all',
  rbac_scope text not null default 'executive_rollup',
  validation_status text not null default 'draft',
  approved_for_executive boolean not null default false,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.insight_provenance_links (
  insight_provenance_link_id uuid primary key default gen_random_uuid(),
  insight_card_id uuid not null references betty_workforce.insight_cards(insight_card_id) on delete cascade,
  link_order integer not null,
  evidence_type text not null,
  source_table text,
  source_record_id uuid,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  raw_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  transformation_name text,
  validation_status text not null default 'unreviewed',
  reviewer_name text,
  why_path text not null,
  rbac_safe_summary text not null,
  created_at timestamptz not null default now()
);

create or replace view betty_workforce.seed_data_quality_dashboard as
select
  coalesce(sf.source_family, dq.target_table) as source_family,
  count(distinct sf.source_file_id) as source_file_count,
  count(distinct r.raw_row_id) as raw_row_count,
  count(distinct dq.data_quality_finding_id) as finding_count,
  count(distinct dq.data_quality_finding_id) filter (
    where dqc.severity in ('error', 'critical')
  ) as critical_finding_count,
  case
    when count(distinct sf.source_file_id) = 0 then 'fail'
    when count(distinct dq.data_quality_finding_id) filter (where dqc.severity in ('error', 'critical')) > 0 then 'warn'
    else 'pass'
  end as quality_status
from betty_workforce.source_files sf
left join betty_workforce.raw_workbook_rows r on r.source_file_id = sf.source_file_id
full join betty_workforce.data_quality_findings dq on dq.source_file_id = sf.source_file_id
left join betty_workforce.data_quality_checks dqc on dqc.data_quality_check_id = dq.data_quality_check_id
group by coalesce(sf.source_family, dq.target_table);

create or replace view betty_workforce.rbac_entitled_people as
select
  p.person_id,
  p.country_code,
  p.role_family,
  p.worker_type,
  p.career_level,
  p.management_level,
  r.role_code,
  g.country_scope,
  g.industry_scope,
  g.field_redaction_policy
from betty_workforce.people p
join betty_workforce.rbac_scope_grants g
  on (g.country_scope = 'SEA' or g.country_scope = p.country_code::text)
join betty_workforce.rbac_roles r using (rbac_role_id);

create or replace view betty_workforce.insight_card_stream as
select
  ic.insight_card_id,
  ic.module_name,
  ic.headline,
  ic.evidence_summary,
  ic.recommended_action,
  ic.confidence_label,
  ic.severity_score,
  ic.country_scope,
  ic.industry_scope,
  ic.rbac_scope,
  ic.validation_status,
  array_agg(ipl.why_path order by ipl.link_order) filter (where ipl.why_path is not null) as why_paths
from betty_workforce.insight_cards ic
left join betty_workforce.insight_provenance_links ipl using (insight_card_id)
where ic.approved_for_executive is true
group by ic.insight_card_id;

insert into betty_workforce.rbac_roles (
  role_code,
  role_name,
  persona_group,
  can_export,
  can_review_market_signals,
  can_review_workforce_data,
  can_administer,
  field_redaction_policy
) values
  ('sea_md', 'SEA MD', 'executive', true, false, false, false, 'aggregate_only'),
  ('country_md', 'Country MD', 'executive', true, false, false, false, 'country_aggregate'),
  ('industry_leader', 'Industry Leader', 'executive', true, false, false, false, 'sector_aggregate'),
  ('ceo', 'CEO', 'executive', true, false, false, false, 'aggregate_only'),
  ('coo', 'COO', 'executive', true, false, false, false, 'aggregate_only'),
  ('cfo', 'CFO', 'executive', true, false, false, false, 'no_compensation_payroll'),
  ('hr_reviewer', 'HR Reviewer', 'reviewer', false, false, true, false, 'personal_data_allowed'),
  ('intelligence_reviewer', 'Intelligence Reviewer', 'reviewer', false, true, false, false, 'market_restricted_allowed'),
  ('admin', 'Admin', 'admin', true, true, true, true, 'admin_review_required')
on conflict (role_code) do update set
  role_name = excluded.role_name,
  persona_group = excluded.persona_group,
  field_redaction_policy = excluded.field_redaction_policy;
