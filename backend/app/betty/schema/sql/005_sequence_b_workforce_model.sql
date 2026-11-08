create schema if not exists betty_workforce;

drop index if exists betty_workforce.people_enterprise_id_uidx;
drop index if exists betty_workforce.people_employee_number_uidx;
drop index if exists betty_workforce.people_people_key_uidx;

create unique index if not exists people_enterprise_id_uidx
  on betty_workforce.people (lower(enterprise_id), worker_type)
  where enterprise_id is not null;

create unique index if not exists people_employee_number_uidx
  on betty_workforce.people (employee_number, worker_type)
  where employee_number is not null;

create unique index if not exists people_people_key_uidx
  on betty_workforce.people (people_key, worker_type)
  where people_key is not null;

alter table betty_workforce.person_skills
  add column if not exists specialisation_status text,
  add column if not exists readiness_scope text not null default 'review'
    check (readiness_scope in ('included', 'out_of_scope', 'review')),
  add column if not exists readiness_rationale text;

alter table betty_workforce.courses
  add column if not exists capability_category text not null default 'Unclassified',
  add column if not exists capability_confidence text not null default 'low'
    check (capability_confidence in ('high', 'medium', 'low')),
  add column if not exists capability_rationale text not null default 'No confident rule matched.',
  add column if not exists capability_review_status text not null default 'human_review_required'
    check (capability_review_status in ('auto_classified', 'human_review_required'));

create table if not exists betty_workforce.capabilities (
  capability_id uuid primary key default gen_random_uuid(),
  capability_name text not null unique,
  detailed_capability_tag text not null,
  radar_domain text not null check (
    radar_domain in (
      'AI Adoption',
      'Data Literacy',
      'Digital Fluency',
      'Agile Delivery',
      'Customer Centricity',
      'Technical',
      'Commercial Acumen',
      'Leadership',
      'Industry Knowledge',
      'Collaboration',
      'Unknown / needs review'
    )
  ),
  skill_type text not null check (skill_type in ('hard', 'soft', 'hybrid')),
  capability_description text not null,
  source_trace text not null default 'Learning Insights Course Name / Session Name classifier',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.course_capability_mappings (
  course_capability_mapping_id uuid primary key default gen_random_uuid(),
  course_id uuid not null references betty_workforce.courses(course_id) on delete cascade,
  capability_id uuid not null references betty_workforce.capabilities(capability_id),
  source_course_title text not null,
  source_session_title text,
  source_evidence_text text not null,
  mapping_confidence text not null check (mapping_confidence in ('high', 'medium', 'low')),
  mapping_rationale text not null,
  mapping_source text not null default 'rule_based'
    check (mapping_source in ('rule_based', 'llm_inferred', 'human_reviewed')),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  primary_mapping boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, capability_id, source_evidence_text)
);

insert into betty_workforce.capabilities (
  capability_name,
  detailed_capability_tag,
  radar_domain,
  skill_type,
  capability_description
) values
  ('AI literacy', 'AI literacy', 'AI Adoption', 'hybrid', 'Ability to use AI tools, agentic AI, automation, prompt workflows, AI-enabled delivery, and AI-assisted decision-making.'),
  ('Data literacy', 'Domain skills', 'Data Literacy', 'hard', 'Ability to interpret, question, use, and communicate with data, analytics, dashboards, and data-driven decisions.'),
  ('Digital fluency', 'Functional / technical skills', 'Digital Fluency', 'hybrid', 'Comfort with digital platforms, collaboration tools, enterprise systems, and technology-enabled ways of working.'),
  ('Agile delivery', 'Domain skills', 'Agile Delivery', 'hybrid', 'Agile methods, sprint delivery, product delivery, iterative execution, scrum, backlog management, and rapid prototyping.'),
  ('Customer centricity', 'Domain skills', 'Customer Centricity', 'soft', 'Customer and client understanding, stakeholder empathy, service design, user needs, and client-value orientation.'),
  ('Technical engineering', 'Functional / technical skills', 'Technical', 'hard', 'Engineering, cloud, cybersecurity, architecture, data platforms, software, AI engineering, integration, analytics, and hard technical skills.'),
  ('Commercial acumen', 'Functional / technical skills', 'Commercial Acumen', 'hybrid', 'Sales, pricing, negotiation, account planning, pipeline, profitability, business case, value articulation, and commercial strategy.'),
  ('Leadership', 'Other human / soft skills', 'Leadership', 'soft', 'People leadership, coaching, feedback, change leadership, strategic decision-making, influencing, and team management.'),
  ('Industry skills', 'Industry skills', 'Industry Knowledge', 'hard', 'Banking, insurance, capital markets, public sector, health, communications, media, technology, products, resources, and sector knowledge.'),
  ('Collaboration', 'Collaboration', 'Collaboration', 'soft', 'Teamwork, cross-functional delivery, stakeholder management, communication, facilitation, conflict resolution, and working across teams.'),
  ('Critical thinking', 'Critical thinking', 'Collaboration', 'soft', 'Critical thinking and structured reasoning needed for ambiguous delivery and workforce decisions.'),
  ('Problem solving', 'Problem solving', 'Collaboration', 'soft', 'Problem solving and issue resolution skills applied across teams and client delivery.'),
  ('Unknown / needs review', 'Unknown / needs review', 'Unknown / needs review', 'hybrid', 'Fallback for vague titles, unexplained acronyms, generic module names, or ambiguous Learning Insights records.')
on conflict (capability_name) do update set
  detailed_capability_tag = excluded.detailed_capability_tag,
  radar_domain = excluded.radar_domain,
  skill_type = excluded.skill_type,
  capability_description = excluded.capability_description,
  is_active = true,
  updated_at = now();

create table if not exists betty_workforce.country_scope_rules (
  country_scope_rule_id uuid primary key default gen_random_uuid(),
  country_code char(2) not null unique,
  country_name text not null,
  default_scope_mode text not null check (
    default_scope_mode in ('supervisory_org_subset', 'country_headcount')
  ),
  supervisory_org_match_regex text,
  scope_basis text not null,
  source_precedence text not null,
  review_status text not null default 'approved'
    check (review_status in ('approved', 'needs_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into betty_workforce.country_scope_rules (
  country_code,
  country_name,
  default_scope_mode,
  supervisory_org_match_regex,
  scope_basis,
  source_precedence,
  review_status
) values
  ('SG', 'Singapore', 'supervisory_org_subset', '(anoop|sea|southeast asia|south east asia|asean)', 'Anoop / SEA supervisory org', 'supervisory_org_over_location', 'approved'),
  ('ID', 'Indonesia', 'supervisory_org_subset', '(anoop|sea|southeast asia|south east asia|asean)', 'Anoop / SEA supervisory org', 'supervisory_org_over_location', 'approved'),
  ('TH', 'Thailand', 'supervisory_org_subset', '(anoop|sea|southeast asia|south east asia|asean)', 'Anoop / SEA supervisory org', 'supervisory_org_over_location', 'approved'),
  ('MY', 'Malaysia', 'country_headcount', null, 'All Malaysia headcount', 'country_location', 'approved')
on conflict (country_code) do update set
  country_name = excluded.country_name,
  default_scope_mode = excluded.default_scope_mode,
  supervisory_org_match_regex = excluded.supervisory_org_match_regex,
  scope_basis = excluded.scope_basis,
  source_precedence = excluded.source_precedence,
  review_status = excluded.review_status,
  updated_at = now();

create table if not exists betty_workforce.industry_cluster_mappings (
  industry_cluster_mapping_id uuid primary key default gen_random_uuid(),
  raw_industry_level_1_pattern text,
  raw_industry_pattern text,
  leadership_cluster text not null check (leadership_cluster in ('MNC', 'HMPS', 'BIG')),
  mapping_confidence text not null default 'medium'
    check (mapping_confidence in ('high', 'medium', 'low')),
  mapping_rationale text not null,
  review_status text not null default 'approved'
    check (review_status in ('approved', 'needs_review')),
  source_trace text not null default 'people.source_row_payload',
  mapping_priority integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into betty_workforce.industry_cluster_mappings (
  raw_industry_level_1_pattern,
  raw_industry_pattern,
  leadership_cluster,
  mapping_confidence,
  mapping_rationale,
  review_status,
  source_trace,
  mapping_priority
) values
  ('%health%', '%', 'HMPS', 'high', 'Health industry values map to Health and Public Service.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 10),
  ('%public%', '%', 'HMPS', 'high', 'Public service values map to Health and Public Service.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 10),
  ('%financial%', '%', 'BIG', 'high', 'Financial Services values map to Banking, Insurance, and GLC.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 20),
  ('%bank%', '%', 'BIG', 'high', 'Banking values map to Banking, Insurance, and GLC.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 20),
  ('%insurance%', '%', 'BIG', 'high', 'Insurance values map to Banking, Insurance, and GLC.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 20),
  ('%capital market%', '%', 'BIG', 'medium', 'Capital markets values map to Banking, Insurance, and GLC.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 20),
  ('%communications%', '%', 'MNC', 'medium', 'Communications and technology clients map to MNC leadership cluster.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 30),
  ('%products%', '%', 'MNC', 'medium', 'Products clients map to MNC leadership cluster.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 30),
  ('%resources%', '%', 'MNC', 'medium', 'Resources clients map to MNC leadership cluster.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 30),
  ('%', '%consumer%', 'MNC', 'medium', 'Consumer industry values map to MNC leadership cluster.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 40),
  ('%', '%glc%', 'BIG', 'medium', 'GLC values map to Banking, Insurance, and GLC.', 'approved', 'people.source_row_payload.Industry Level 1 / Industry', 40)
on conflict do nothing;

create or replace view betty_workforce.scoped_workforce_people as
select
  p.*,
  csr.country_name,
  csr.default_scope_mode,
  csr.scope_basis,
  csr.source_precedence,
  case
    when csr.country_code is null then false
    when csr.default_scope_mode = 'country_headcount' then true
    when csr.default_scope_mode = 'supervisory_org_subset'
      and lower(concat_ws(' ',
        ou.org_unit_name,
        ou.hierarchy_path,
        p.market,
        p.source_row_payload->>'Supervisory Organization',
        p.source_row_payload->>'Supervisory Organization Level 1',
        p.source_row_payload->>'Supervisory Organization Level 2',
        p.source_row_payload->>'Supervisory Organization Level 3',
        p.source_row_payload->>'Org Unit Level 1',
        p.source_row_payload->>'Org Unit Level 2',
        p.source_row_payload->>'Org Unit Level 3'
      )) ~ csr.supervisory_org_match_regex then true
    else false
  end as in_default_country_scope,
  case
    when csr.country_code is null then 'No country scope rule configured'
    when csr.default_scope_mode = 'country_headcount' then csr.scope_basis
    when csr.default_scope_mode = 'supervisory_org_subset' then csr.scope_basis
    else 'Unknown scope basis'
  end as default_scope_explanation
from betty_workforce.people p
left join betty_workforce.org_units ou
  on ou.org_unit_id = p.org_unit_id
left join betty_workforce.country_scope_rules csr
  on csr.country_code = p.country_code;

create or replace view betty_workforce.workforce_scope_reconciliation as
select
  coalesce(csr.country_code, p.country_code, 'NA') as country_code,
  coalesce(csr.country_name, p.country_code::text, 'Other / unmapped') as country_name,
  coalesce(csr.default_scope_mode, 'unmapped') as default_scope_mode,
  coalesce(csr.scope_basis, 'No country scope rule configured') as scope_basis,
  coalesce(csr.source_precedence, 'review_required') as source_precedence,
  p.worker_type,
  count(*)::int as source_headcount,
  count(*) filter (where swp.in_default_country_scope)::int as scoped_headcount,
  count(*) filter (where not coalesce(swp.in_default_country_scope, false))::int as excluded_headcount
from betty_workforce.people p
left join betty_workforce.country_scope_rules csr
  on csr.country_code = p.country_code
left join betty_workforce.scoped_workforce_people swp
  on swp.person_id = p.person_id
group by
  coalesce(csr.country_code, p.country_code, 'NA'),
  coalesce(csr.country_name, p.country_code::text, 'Other / unmapped'),
  coalesce(csr.default_scope_mode, 'unmapped'),
  coalesce(csr.scope_basis, 'No country scope rule configured'),
  coalesce(csr.source_precedence, 'review_required'),
  p.worker_type;

create or replace view betty_workforce.workforce_industry_clusters as
select
  p.person_id,
  p.worker_type,
  p.country_code,
  coalesce(nullif(btrim(p.source_row_payload->>'Industry Level 1'), ''), 'Not provided') as raw_industry_level_1,
  coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), 'Not provided') as raw_industry,
  coalesce(m.leadership_cluster, 'Unmapped') as leadership_cluster,
  coalesce(m.mapping_confidence, 'low') as mapping_confidence,
  coalesce(m.mapping_rationale, 'No approved mapping rule matched; route for human review.') as mapping_rationale,
  coalesce(m.review_status <> 'approved', true) as requires_human_review,
  coalesce(m.source_trace, 'people.source_row_payload.Industry Level 1 / Industry') as source_trace
from betty_workforce.scoped_workforce_people p
left join lateral (
  select *
  from betty_workforce.industry_cluster_mappings m
  where lower(coalesce(nullif(btrim(p.source_row_payload->>'Industry Level 1'), ''), '')) like lower(coalesce(m.raw_industry_level_1_pattern, '%'))
    and lower(coalesce(nullif(btrim(p.source_row_payload->>'Industry'), ''), '')) like lower(coalesce(m.raw_industry_pattern, '%'))
  order by m.mapping_priority, m.industry_cluster_mapping_id
  limit 1
) m on true
where p.in_default_country_scope is true;

insert into betty_workforce.data_quality_checks (
  check_name,
  severity,
  target_table,
  check_sql,
  description
) values
  (
    'sequence_b_unscoped_demo_country_rows',
    'warning',
    'people',
    $$select person_id, country_code, worker_type from betty_workforce.scoped_workforce_people where country_code in ('SG', 'ID', 'TH', 'MY') and in_default_country_scope is false$$,
    'Flags rows excluded by the Sequence B country and supervisory-org default scoping rules.'
  ),
  (
    'sequence_b_unmapped_industry_clusters',
    'warning',
    'people',
    $$select person_id, raw_industry_level_1, raw_industry from betty_workforce.workforce_industry_clusters where leadership_cluster = 'Unmapped'$$,
    'Flags workforce rows whose raw Industry Level 1 / Industry values need cluster mapping review.'
  ),
  (
    'sequence_b_learning_low_confidence_review',
    'info',
    'course_capability_mappings',
    $$select m.course_capability_mapping_id, m.source_course_title, c.capability_name, c.radar_domain, m.mapping_confidence, m.mapping_rationale from betty_workforce.course_capability_mappings m join betty_workforce.capabilities c using (capability_id) where m.review_status = 'pending' or m.mapping_confidence = 'low'$$,
    'Queues low-confidence Learning Insights capability classifications for human review.'
  )
on conflict (check_name) do update set
  severity = excluded.severity,
  target_table = excluded.target_table,
  check_sql = excluded.check_sql,
  description = excluded.description;
