alter table if exists betty_workforce.source_files
  drop constraint if exists source_files_source_family_check;

alter table if exists betty_workforce.source_files
  add constraint source_files_source_family_check check (source_family in (
    'employee_headcount',
    'contingent_workforce',
    'skills_specialisations',
    'learning_activity',
    'ddss_demand'
  ));

create table if not exists betty_workforce.ref_supply_status (
  status text primary key,
  sort_order integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into betty_workforce.ref_supply_status (status, sort_order) values
  ('GAP', 10),
  ('Confirming', 20),
  ('On-hold', 30),
  ('Proposed', 40),
  ('Filled', 50),
  ('Filled - Pending Joiner', 60),
  ('Cancelled', 70)
on conflict (status) do update set
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

create table if not exists betty_workforce.ref_fulfillment_channel (
  channel text primary key,
  sort_order integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into betty_workforce.ref_fulfillment_channel (channel, sort_order) values
  ('Internal', 10),
  ('Recruiting', 20),
  ('Contractor', 30)
on conflict (channel) do update set
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

create table if not exists betty_workforce.client_cluster (
  cluster text primary key,
  cg text not null,
  master_client_name text not null,
  sub_cg text not null,
  priority text not null default 'Standard' check (priority in ('Priority', 'Standard')),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_cluster_has_values check (
    nullif(btrim(cluster), '') is not null
    and nullif(btrim(master_client_name), '') is not null
  )
);

create index if not exists client_cluster_master_client_idx
  on betty_workforce.client_cluster (lower(master_client_name));

create index if not exists client_cluster_priority_idx
  on betty_workforce.client_cluster (priority);

create table if not exists betty_workforce.demand_roles (
  role_id text primary key,
  role_number text,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'TH', 'ID', 'PH')),
  country_name text not null,
  cluster text references betty_workforce.client_cluster(cluster),
  deal_client_group text,
  master_client_name text,
  service_group text,
  role_status text not null references betty_workforce.ref_supply_status(status),
  fulfillment_channel text not null references betty_workforce.ref_fulfillment_channel(channel),
  demand_type text,
  priority text,
  win_probability_status text,
  skill_category_group text,
  role_job_family_group text,
  quarter text,
  role_start_date date,
  role_end_date date,
  aging_days numeric(10,2) check (aging_days >= 0),
  is_overdue boolean not null default false,
  is_priority_account boolean not null default false,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists demand_roles_country_idx on betty_workforce.demand_roles (country_code);
create index if not exists demand_roles_status_idx on betty_workforce.demand_roles (role_status);
create index if not exists demand_roles_channel_idx on betty_workforce.demand_roles (fulfillment_channel);
create index if not exists demand_roles_cluster_idx on betty_workforce.demand_roles (cluster);
create index if not exists demand_roles_skill_category_idx on betty_workforce.demand_roles (skill_category_group);
create index if not exists demand_roles_priority_account_idx on betty_workforce.demand_roles (is_priority_account);

create table if not exists betty_workforce.overall_demands (
  overall_demand_id bigserial primary key,
  role_id text,
  role_number text,
  country_code char(2) check (country_code in ('SG', 'MY', 'TH', 'ID', 'PH')),
  country_name text,
  cluster text references betty_workforce.client_cluster(cluster),
  deal_client_group text,
  master_client_name text,
  parent_client_name text,
  service_group text,
  market_unit text,
  deal_market text,
  is_g150 boolean not null default false,
  is_diamond boolean not null default false,
  snapshot_date date not null,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint overall_demands_not_empty check (
    role_id is not null
    or role_number is not null
    or master_client_name is not null
    or source_row_payload <> '{}'::jsonb
  )
);

create index if not exists overall_demands_role_idx on betty_workforce.overall_demands (role_id);
create index if not exists overall_demands_country_idx on betty_workforce.overall_demands (country_code);
create index if not exists overall_demands_snapshot_idx on betty_workforce.overall_demands (snapshot_date);

create table if not exists betty_workforce.mu_demands (
  mu_demand_id bigserial primary key,
  role_id text,
  role_number text,
  country_code char(2) check (country_code in ('SG', 'MY', 'TH', 'ID', 'PH')),
  country_name text,
  market_unit text,
  service_group text,
  cluster text references betty_workforce.client_cluster(cluster),
  deal_client_group text,
  master_client_name text,
  role_status text,
  fulfillment_channel text,
  snapshot_date date not null,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mu_demands_not_empty check (
    role_id is not null
    or role_number is not null
    or market_unit is not null
    or source_row_payload <> '{}'::jsonb
  )
);

create index if not exists mu_demands_role_idx on betty_workforce.mu_demands (role_id);
create index if not exists mu_demands_country_idx on betty_workforce.mu_demands (country_code);
create index if not exists mu_demands_market_unit_idx on betty_workforce.mu_demands (market_unit);

create table if not exists betty_workforce.proactive_demands (
  proactive_demand_id bigserial primary key,
  role_id text not null,
  date_logged date,
  country_name text not null check (country_name in ('Singapore', 'Malaysia', 'Thailand', 'Indonesia')),
  country_code char(2) generated always as (
    case country_name
      when 'Singapore' then 'SG'::char(2)
      when 'Malaysia' then 'MY'::char(2)
      when 'Thailand' then 'TH'::char(2)
      when 'Indonesia' then 'ID'::char(2)
      else null
    end
  ) stored,
  tpo text,
  service_group text,
  business_case text,
  management_level_group text,
  client_name text,
  cluster text references betty_workforce.client_cluster(cluster),
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id),
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists proactive_demands_country_idx on betty_workforce.proactive_demands (country_code);
create index if not exists proactive_demands_client_idx on betty_workforce.proactive_demands (lower(client_name));

create table if not exists betty_workforce.role_skill (
  role_skill_id bigserial primary key,
  role_id text not null references betty_workforce.demand_roles(role_id) on delete cascade,
  skill text not null,
  skill_normalized text generated always as (lower(btrim(skill))) stored,
  skill_category_group text not null,
  skill_rank text not null check (skill_rank in ('primary', 'secondary', 'other')),
  proficiency text check (proficiency in ('P1', 'P2', 'P3', 'P4', 'P5')),
  parse_confidence numeric(5,4) not null default 1.0000 check (parse_confidence >= 0 and parse_confidence <= 1),
  source_cell_name text,
  source_cell_value text,
  source_row_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (role_id, skill_normalized, skill_rank)
);

create index if not exists role_skill_category_country_idx
  on betty_workforce.role_skill (skill_category_group, role_id);

create table if not exists betty_workforce.supply_pipeline (
  supply_pipeline_id bigserial primary key,
  role_id text not null references betty_workforce.demand_roles(role_id) on delete cascade,
  stage text not null references betty_workforce.ref_supply_status(status),
  channel text references betty_workforce.ref_fulfillment_channel(channel),
  candidate_count integer not null default 1 check (candidate_count >= 0),
  source_columns jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists supply_pipeline_stage_idx on betty_workforce.supply_pipeline (stage);
create unique index if not exists supply_pipeline_role_stage_channel_uidx
  on betty_workforce.supply_pipeline (role_id, stage, coalesce(channel, ''));

create or replace view betty_workforce.ddss_demand_filter_options as
select 'country' as filter_key, country_code as value, max(country_name) as label, count(*)::int as row_count
from betty_workforce.demand_roles
group by country_code
union all
select 'cluster', cluster, cluster, count(*)::int
from betty_workforce.demand_roles
where cluster is not null
group by cluster
union all
select 'deal_client_group', deal_client_group, deal_client_group, count(*)::int
from betty_workforce.demand_roles
where deal_client_group is not null
group by deal_client_group
union all
select 'service_group', service_group, service_group, count(*)::int
from betty_workforce.demand_roles
where service_group is not null
group by service_group
union all
select 'role_status', role_status, role_status, count(*)::int
from betty_workforce.demand_roles
group by role_status
union all
select 'fulfillment_channel', fulfillment_channel, fulfillment_channel, count(*)::int
from betty_workforce.demand_roles
group by fulfillment_channel
union all
select 'demand_type', demand_type, demand_type, count(*)::int
from betty_workforce.demand_roles
where demand_type is not null
group by demand_type
union all
select 'priority', priority, priority, count(*)::int
from betty_workforce.demand_roles
where priority is not null
group by priority
union all
select 'win_probability_status', win_probability_status, win_probability_status, count(*)::int
from betty_workforce.demand_roles
where win_probability_status is not null
group by win_probability_status
union all
select 'skill_category_group', skill_category_group, skill_category_group, count(*)::int
from betty_workforce.demand_roles
where skill_category_group is not null
group by skill_category_group
union all
select 'role_job_family_group', role_job_family_group, role_job_family_group, count(*)::int
from betty_workforce.demand_roles
where role_job_family_group is not null
group by role_job_family_group
union all
select 'quarter', quarter, quarter, count(*)::int
from betty_workforce.demand_roles
where quarter is not null
group by quarter
union all
select 'priority_account', is_priority_account::text, case when is_priority_account then 'Priority' else 'Standard' end, count(*)::int
from betty_workforce.demand_roles
group by is_priority_account;

create or replace view betty_workforce.ddss_demand_acceptance_matrix as
select 'demand_roles_count' as check_name, count(*)::numeric as actual_value, 4360::numeric as expected_value
from betty_workforce.demand_roles
union all
select 'overall_demands_count', count(*)::numeric, 4938::numeric
from betty_workforce.overall_demands
union all
select 'mu_demands_count', count(*)::numeric, 3782::numeric
from betty_workforce.mu_demands
union all
select 'proactive_demands_count', count(*)::numeric, 44::numeric
from betty_workforce.proactive_demands
union all
select 'client_cluster_count', count(*)::numeric, 300::numeric
from betty_workforce.client_cluster
union all
select 'client_cluster_priority_count', count(*) filter (where priority = 'Priority')::numeric, 101::numeric
from betty_workforce.client_cluster
union all
select 'overdue_role_count', count(*) filter (where is_overdue)::numeric, 90::numeric
from betty_workforce.demand_roles
union all
select 'critical_priority_count', count(*) filter (where priority = 'Critical')::numeric, 49::numeric
from betty_workforce.demand_roles
union all
select 'high_priority_count', count(*) filter (where priority = 'High')::numeric, 375::numeric
from betty_workforce.demand_roles
union all
select 'supply_status_count', count(*)::numeric, 7::numeric
from betty_workforce.ref_supply_status
union all
select 'fulfillment_channel_count', count(*)::numeric, 3::numeric
from betty_workforce.ref_fulfillment_channel
union all
select 'demand_roles_country_my_count', count(*) filter (where country_code = 'MY')::numeric, 1777::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_country_sg_count', count(*) filter (where country_code = 'SG')::numeric, 1207::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_country_th_count', count(*) filter (where country_code = 'TH')::numeric, 1053::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_country_id_count', count(*) filter (where country_code = 'ID')::numeric, 315::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_country_ph_count', count(*) filter (where country_code = 'PH')::numeric, 8::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_status_gap_count', count(*) filter (where role_status = 'GAP')::numeric, 2388::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_status_proposed_count', count(*) filter (where role_status = 'Proposed')::numeric, 1059::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_status_confirming_count', count(*) filter (where role_status = 'Confirming')::numeric, 580::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_channel_internal_count', count(*) filter (where fulfillment_channel = 'Internal')::numeric, 2978::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_channel_recruiting_count', count(*) filter (where fulfillment_channel = 'Recruiting')::numeric, 953::numeric
from betty_workforce.demand_roles
union all
select 'demand_roles_channel_contractor_count', count(*) filter (where fulfillment_channel = 'Contractor')::numeric, 429::numeric
from betty_workforce.demand_roles
union all
select 'mean_aging_days', coalesce(round(avg(aging_days)::numeric, 1), 0), 65.9::numeric
from betty_workforce.demand_roles
union all
select 'role_skill_parse_coverage_percent_min',
  coalesce(
    round(
      (
        count(distinct role_id) filter (where parse_confidence >= 0.99)::numeric
        / greatest((select count(*)::numeric from betty_workforce.demand_roles), 1)
      ) * 100,
      1
    ),
    0
  ),
  99::numeric
from betty_workforce.role_skill
union all
select 'role_skill_architecture_count', count(distinct role_id) filter (where skill_category_group = 'Architecture')::numeric, 776::numeric
from betty_workforce.role_skill
union all
select 'role_skill_sap_count', count(distinct role_id) filter (where skill_category_group = 'SAP')::numeric, 290::numeric
from betty_workforce.role_skill
union all
select 'role_skill_ai_data_count', count(distinct role_id) filter (where skill_category_group = 'AI & Data')::numeric, 257::numeric
from betty_workforce.role_skill;
