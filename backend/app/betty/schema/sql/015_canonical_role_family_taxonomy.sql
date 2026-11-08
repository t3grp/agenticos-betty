create table if not exists betty_workforce.role_family_taxonomy (
  canonical_role_family_key text primary key,
  display_name text not null,
  description text not null,
  taxonomy_version text not null default 'canonical-role-family-2026-v1',
  sort_order integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into betty_workforce.role_family_taxonomy (
  canonical_role_family_key,
  display_name,
  description,
  sort_order
)
values
  ('STRATEGY_CONSULTING', 'Strategy and consulting', 'Management consulting, advisory, strategy, operating model, and executive transformation roles.', 10),
  ('BUSINESS_ARCHITECTURE_ANALYSIS', 'Business architecture and analysis', 'Business architecture, business analysis, process design, requirements, and functional design roles.', 20),
  ('PRODUCT_EXPERIENCE', 'Product and experience', 'Product management, UX, service design, customer experience, and digital product ownership roles.', 30),
  ('SOFTWARE_ENGINEERING_ARCHITECTURE', 'Software engineering and architecture', 'Application engineering, software development, solution architecture, testing, and technical design roles.', 40),
  ('DATA_AI_ANALYTICS', 'Data, AI, and analytics', 'Data engineering, analytics, AI, machine learning, BI, data science, and database specialist roles.', 50),
  ('CLOUD_INFRASTRUCTURE_PLATFORMS', 'Cloud, infrastructure, and platforms', 'Cloud, infrastructure, platform engineering, DevOps, SRE, network, and systems operations roles.', 60),
  ('CYBER_RISK_TRUST_SAFETY', 'Cyber, risk, trust, and safety', 'Cybersecurity, technology risk, compliance, trust and safety, fraud, assurance, and controls roles.', 70),
  ('ENTERPRISE_PLATFORMS', 'Enterprise platforms', 'SAP, Salesforce, Oracle, Workday, ServiceNow, ERP, CRM, HCM, and enterprise platform roles.', 80),
  ('PROGRAM_TRANSFORMATION_DELIVERY', 'Program, transformation, and delivery', 'Program management, project management, transformation delivery, scrum, PMO, and change delivery roles.', 90),
  ('OPERATIONS_SERVICE_DELIVERY', 'Operations and service delivery', 'Operations, managed services, customer service, support, delivery operations, and process execution roles.', 100),
  ('SALES_MARKETING_GROWTH', 'Sales, marketing, and growth', 'Sales, marketing, business development, growth, partnerships, campaign, and commercial roles.', 110),
  ('CORPORATE_FUNCTIONS', 'Corporate functions', 'Finance, HR, legal, procurement, workplace, administration, and internal corporate services roles.', 120),
  ('INDUSTRY_FUNCTIONAL_ADVISORY', 'Industry and functional advisory', 'Industry-domain, sector-specialist, and functional advisory roles that are not primarily technical delivery.', 130),
  ('OTHER_UNCLASSIFIED', 'Other or unclassified', 'Insufficient evidence, generic postings, mixed roles, or categories requiring review.', 140)
on conflict (canonical_role_family_key) do update set
  display_name = excluded.display_name,
  description = excluded.description,
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

create table if not exists betty_workforce.role_family_aliases (
  role_family_alias_id uuid primary key default gen_random_uuid(),
  source_system text not null check (source_system in ('internal_people', 'external_postings')),
  raw_role_family text not null,
  canonical_role_family_key text not null references betty_workforce.role_family_taxonomy(canonical_role_family_key),
  taxonomy_version text not null default 'canonical-role-family-2026-v1',
  mapping_method text not null check (mapping_method in ('manual', 'deterministic', 'llm')),
  confidence_score numeric not null default 0.5000 check (confidence_score >= 0 and confidence_score <= 1),
  review_status text not null default 'pending' check (review_status in ('approved', 'pending')),
  mapping_rationale text not null,
  llm_prompt_version text,
  source_batch_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists role_family_aliases_source_raw_uidx
  on betty_workforce.role_family_aliases (
    source_system,
    lower(btrim(raw_role_family)),
    taxonomy_version
  );

create index if not exists role_family_aliases_canonical_idx
  on betty_workforce.role_family_aliases (canonical_role_family_key, review_status);

create table if not exists betty_workforce.external_posting_role_family_mappings (
  job_posting_id uuid primary key references betty_workforce.job_postings(job_posting_id) on delete cascade,
  canonical_role_family_key text not null references betty_workforce.role_family_taxonomy(canonical_role_family_key),
  source_role_family text,
  job_title_normalized text,
  evidence_skill_names text[] not null default '{}'::text[],
  evidence_sector text,
  confidence_score numeric not null default 0.5000 check (confidence_score >= 0 and confidence_score <= 1),
  review_status text not null default 'pending' check (review_status in ('approved', 'pending')),
  mapping_method text not null default 'llm' check (mapping_method in ('manual', 'deterministic', 'llm')),
  mapping_rationale text not null,
  llm_prompt_version text,
  source_batch_id text,
  mapped_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists external_posting_role_family_mappings_canonical_idx
  on betty_workforce.external_posting_role_family_mappings (canonical_role_family_key, review_status);

insert into betty_workforce.role_family_aliases (
  source_system,
  raw_role_family,
  canonical_role_family_key,
  mapping_method,
  confidence_score,
  review_status,
  mapping_rationale
)
values
  ('external_postings', 'cloud', 'CLOUD_INFRASTRUCTURE_PLATFORMS', 'deterministic', 0.9000, 'approved', 'External cloud bucket maps to cloud, infrastructure, and platform roles.'),
  ('external_postings', 'consulting', 'STRATEGY_CONSULTING', 'deterministic', 0.8500, 'approved', 'External consulting bucket maps to strategy and consulting roles.'),
  ('external_postings', 'cybersecurity', 'CYBER_RISK_TRUST_SAFETY', 'deterministic', 0.9000, 'approved', 'External cybersecurity bucket maps to cyber, risk, trust, and safety roles.'),
  ('external_postings', 'data', 'DATA_AI_ANALYTICS', 'deterministic', 0.9000, 'approved', 'External data bucket maps to data, AI, and analytics roles.'),
  ('external_postings', 'operations', 'OPERATIONS_SERVICE_DELIVERY', 'deterministic', 0.8500, 'approved', 'External operations bucket maps to operations and service delivery roles.'),
  ('external_postings', 'other', 'OTHER_UNCLASSIFIED', 'deterministic', 0.6500, 'pending', 'External other bucket is intentionally retained as a review category.'),
  ('external_postings', 'product', 'PRODUCT_EXPERIENCE', 'deterministic', 0.8500, 'approved', 'External product bucket maps to product and experience roles.'),
  ('external_postings', 'software engineering', 'SOFTWARE_ENGINEERING_ARCHITECTURE', 'deterministic', 0.9000, 'approved', 'External software engineering bucket maps to software engineering and architecture roles.'),
  ('internal_people', 'Business Architecture', 'BUSINESS_ARCHITECTURE_ANALYSIS', 'deterministic', 0.9000, 'approved', 'Internal business architecture label maps to business architecture and analysis.'),
  ('internal_people', 'Database Administration', 'DATA_AI_ANALYTICS', 'deterministic', 0.8000, 'approved', 'Internal database administration label maps to data, AI, and analytics.'),
  ('internal_people', 'Mgmt Consulting', 'STRATEGY_CONSULTING', 'deterministic', 0.9000, 'approved', 'Internal management consulting label maps to strategy and consulting.'),
  ('internal_people', 'Program and Project Management', 'PROGRAM_TRANSFORMATION_DELIVERY', 'deterministic', 0.9000, 'approved', 'Internal program and project management label maps to program, transformation, and delivery.'),
  ('internal_people', 'Solution Architecture', 'SOFTWARE_ENGINEERING_ARCHITECTURE', 'deterministic', 0.8500, 'approved', 'Internal solution architecture label maps to software engineering and architecture.'),
  ('internal_people', 'Trust & Safety', 'CYBER_RISK_TRUST_SAFETY', 'deterministic', 0.8500, 'approved', 'Internal trust and safety label maps to cyber, risk, trust, and safety.')
on conflict (source_system, lower(btrim(raw_role_family)), taxonomy_version) do update set
  canonical_role_family_key = excluded.canonical_role_family_key,
  mapping_method = excluded.mapping_method,
  confidence_score = excluded.confidence_score,
  review_status = excluded.review_status,
  mapping_rationale = excluded.mapping_rationale,
  updated_at = now();

create or replace view betty_workforce.canonical_internal_role_family_supply as
select
  p.country_code,
  coalesce(a.canonical_role_family_key, 'OTHER_UNCLASSIFIED') as canonical_role_family_key,
  t.display_name as canonical_role_family_name,
  count(distinct p.person_id)::int as internal_supply,
  count(distinct p.role_family)::int as raw_role_family_count,
  count(*) filter (where a.role_family_alias_id is null)::int as unmapped_people_count
from betty_workforce.people p
left join betty_workforce.role_family_aliases a
  on a.source_system = 'internal_people'
  and lower(btrim(a.raw_role_family)) = lower(btrim(p.role_family))
  and a.taxonomy_version = 'canonical-role-family-2026-v1'
left join betty_workforce.role_family_taxonomy t
  on t.canonical_role_family_key = coalesce(a.canonical_role_family_key, 'OTHER_UNCLASSIFIED')
where p.role_family is not null
  and nullif(btrim(p.role_family), '') is not null
group by 1, 2, 3;

create or replace view betty_workforce.canonical_external_role_family_demand as
select
  coalesce(ms.source_country, jp.location_country) as country_code,
  coalesce(m.canonical_role_family_key, a.canonical_role_family_key, 'OTHER_UNCLASSIFIED') as canonical_role_family_key,
  t.display_name as canonical_role_family_name,
  count(distinct jp.job_posting_id)::int as external_demand,
  count(distinct jp.role_family)::int as raw_role_family_count,
  count(*) filter (
    where m.job_posting_id is null
      and a.role_family_alias_id is null
  )::int as unmapped_posting_count
from betty_workforce.job_postings jp
left join betty_workforce.market_sources ms using (market_source_id)
left join betty_workforce.external_posting_role_family_mappings m using (job_posting_id)
left join betty_workforce.role_family_aliases a
  on a.source_system = 'external_postings'
  and lower(btrim(a.raw_role_family)) = lower(btrim(jp.role_family))
  and a.taxonomy_version = 'canonical-role-family-2026-v1'
left join betty_workforce.role_family_taxonomy t
  on t.canonical_role_family_key = coalesce(m.canonical_role_family_key, a.canonical_role_family_key, 'OTHER_UNCLASSIFIED')
where jp.role_family is not null
  and nullif(btrim(jp.role_family), '') is not null
group by 1, 2, 3;

create or replace view betty_workforce.canonical_role_family_comparison as
select
  coalesce(i.country_code, e.country_code) as country_code,
  coalesce(i.canonical_role_family_key, e.canonical_role_family_key) as canonical_role_family_key,
  coalesce(i.canonical_role_family_name, e.canonical_role_family_name) as canonical_role_family_name,
  coalesce(i.internal_supply, 0)::int as internal_supply,
  coalesce(e.external_demand, 0)::int as external_demand,
  coalesce(i.unmapped_people_count, 0)::int as unmapped_people_count,
  coalesce(e.unmapped_posting_count, 0)::int as unmapped_posting_count
from betty_workforce.canonical_internal_role_family_supply i
full join betty_workforce.canonical_external_role_family_demand e
  on e.country_code is not distinct from i.country_code
  and e.canonical_role_family_key = i.canonical_role_family_key;
