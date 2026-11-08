create schema if not exists betty_workforce;

create extension if not exists pgcrypto;

create table if not exists betty_workforce.market_sources (
  market_source_id uuid primary key default gen_random_uuid(),
  source_name text not null,
  source_type text not null check (source_type in (
    'job portal',
    'ATS',
    'employer site',
    'social platform',
    'article',
    'forum',
    'survey',
    'review site',
    'synthetic seed',
    'other'
  )),
  source_url text,
  source_country char(2) not null default 'SG',
  source_region text not null default 'Singapore-only',
  extraction_date timestamptz not null default now(),
  posting_snapshot_date date,
  extraction_method text not null check (extraction_method in (
    'scrape',
    'API',
    'manual upload',
    'synthetic seed',
    'human-entered',
    'other'
  )),
  raw_html_available boolean not null default false,
  source_confidence numeric(5,4) not null default 0.5000
    check (source_confidence >= 0 and source_confidence <= 1),
  duplicate_group_id text,
  provenance_notes text,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists market_sources_natural_key_uidx
  on betty_workforce.market_sources (
    lower(source_name),
    coalesce(source_url, ''),
    extraction_method
  );

create table if not exists betty_workforce.market_companies (
  market_company_id uuid primary key default gen_random_uuid(),
  company_name text not null,
  company_normalized_name text not null,
  company_domain text,
  company_industry_raw text,
  company_industry_normalized text,
  company_size_band text check (company_size_band in (
    'startup',
    'SME',
    'enterprise',
    'MNC',
    'government-linked',
    'unknown'
  )),
  company_country char(2),
  company_location text,
  is_mnc text not null default 'unknown' check (is_mnc in ('yes', 'no', 'unknown')),
  is_glc text not null default 'unknown' check (is_glc in ('yes', 'no', 'unknown')),
  is_government_or_public_sector text not null default 'unknown'
    check (is_government_or_public_sector in ('yes', 'no', 'unknown')),
  company_sector_tag text not null default 'Other' check (company_sector_tag in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC',
    'Other'
  )),
  company_sector_confidence numeric(5,4) not null default 0.5000
    check (company_sector_confidence >= 0 and company_sector_confidence <= 1),
  company_sector_reasoning text,
  requires_human_review boolean not null default true,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists market_companies_natural_key_uidx
  on betty_workforce.market_companies (
    lower(company_normalized_name),
    coalesce(company_domain, '')
  );

create index if not exists market_companies_sector_idx
  on betty_workforce.market_companies (company_sector_tag);

create table if not exists betty_workforce.job_postings (
  job_posting_id uuid primary key default gen_random_uuid(),
  market_source_id uuid not null references betty_workforce.market_sources(market_source_id),
  market_company_id uuid references betty_workforce.market_companies(market_company_id),
  duplicate_group_id text,
  job_title_raw text not null,
  job_title_normalized text,
  role_family text,
  role_level_raw text,
  role_level_normalized text check (role_level_normalized in (
    'intern',
    'associate',
    'analyst',
    'consultant',
    'manager',
    'senior manager',
    'director',
    'executive',
    'unknown'
  )),
  employment_type text check (employment_type in (
    'full-time',
    'contract',
    'part-time',
    'internship',
    'freelance',
    'unknown'
  )),
  work_arrangement text check (work_arrangement in (
    'onsite',
    'hybrid',
    'remote',
    'unspecified'
  )),
  location_raw text,
  location_country char(2),
  location_city text,
  salary_min numeric(14,2),
  salary_max numeric(14,2),
  salary_currency char(3),
  years_experience_min numeric(4,1),
  years_experience_max numeric(4,1),
  education_requirement text,
  certifications_required text[] not null default array[]::text[],
  security_clearance_required text not null default 'unknown'
    check (security_clearance_required in ('yes', 'no', 'unknown')),
  job_posted_date date,
  job_closing_date date,
  job_status text not null default 'active' check (job_status in (
    'active',
    'expired',
    'duplicated',
    'unavailable',
    'synthetic'
  )),
  posting_confidence numeric(5,4) not null default 0.5000
    check (posting_confidence >= 0 and posting_confidence <= 1),
  raw_text text,
  source_url text,
  source_payload jsonb not null default '{}'::jsonb,
  synthetic_data_flag boolean not null default false,
  synthetic_data_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint salary_bounds_are_ordered check (
    salary_min is null or salary_max is null or salary_min <= salary_max
  ),
  constraint experience_bounds_are_ordered check (
    years_experience_min is null
    or years_experience_max is null
    or years_experience_min <= years_experience_max
  )
);

create index if not exists job_postings_posted_date_idx
  on betty_workforce.job_postings (job_posted_date);

create index if not exists job_postings_company_idx
  on betty_workforce.job_postings (market_company_id);

create index if not exists job_postings_duplicate_group_idx
  on betty_workforce.job_postings (duplicate_group_id)
  where duplicate_group_id is not null;

create table if not exists betty_workforce.job_posting_skills (
  job_posting_skill_id uuid primary key default gen_random_uuid(),
  job_posting_id uuid not null references betty_workforce.job_postings(job_posting_id) on delete cascade,
  skill_id uuid references betty_workforce.skills(skill_id),
  skill_name_raw text not null,
  skill_name_normalized text not null,
  skill_category text check (skill_category in (
    'technical',
    'functional',
    'industry',
    'leadership',
    'AI',
    'data',
    'cloud',
    'security',
    'other'
  )),
  skill_type text not null default 'implied' check (skill_type in (
    'required',
    'preferred',
    'implied'
  )),
  skill_priority text not null default 'unknown' check (skill_priority in (
    'critical',
    'important',
    'optional',
    'unknown'
  )),
  skill_confidence numeric(5,4) not null default 0.5000
    check (skill_confidence >= 0 and skill_confidence <= 1),
  tool_or_platform text,
  programming_language text,
  framework_or_methodology text,
  domain_knowledge text,
  ai_related_flag boolean not null default false,
  data_related_flag boolean not null default false,
  cloud_related_flag boolean not null default false,
  security_related_flag boolean not null default false,
  skill_cluster text,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists job_posting_skills_natural_key_uidx
  on betty_workforce.job_posting_skills (
    job_posting_id,
    lower(skill_name_normalized),
    skill_type
  );

create index if not exists job_posting_skills_skill_idx
  on betty_workforce.job_posting_skills (skill_id);

create table if not exists betty_workforce.sector_classifications (
  sector_classification_id uuid primary key default gen_random_uuid(),
  market_company_id uuid references betty_workforce.market_companies(market_company_id),
  job_posting_id uuid references betty_workforce.job_postings(job_posting_id) on delete cascade,
  priority_sector text not null check (priority_sector in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC'
  )),
  secondary_sector text,
  sector_source_signal text not null check (sector_source_signal in (
    'company industry',
    'job content',
    'employer name',
    'keywords',
    'human input',
    'other'
  )),
  sector_confidence text not null default 'medium' check (sector_confidence in (
    'high',
    'medium',
    'low'
  )),
  sector_reasoning text not null,
  ambiguous_sector_flag boolean not null default false,
  human_review_required boolean not null default true,
  review_reason text,
  created_at timestamptz not null default now(),
  constraint sector_classification_has_target check (
    market_company_id is not null or job_posting_id is not null
  )
);

create index if not exists sector_classifications_sector_idx
  on betty_workforce.sector_classifications (priority_sector);

create table if not exists betty_workforce.market_trends (
  market_trend_id uuid primary key default gen_random_uuid(),
  trend_window text not null check (trend_window in ('7d', '30d', '90d')),
  window_start_date date not null,
  window_end_date date not null,
  priority_sector text check (priority_sector in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC',
    'Other'
  )),
  role_family text,
  skill_id uuid references betty_workforce.skills(skill_id),
  skill_name_normalized text,
  posting_count integer not null default 0,
  unique_company_count integer not null default 0,
  unique_role_count integer not null default 0,
  skill_mention_count integer not null default 0,
  sector_posting_count integer not null default 0,
  growth_rate_vs_previous_window numeric(8,4),
  newly_emerging_skill_flag boolean not null default false,
  declining_skill_flag boolean not null default false,
  hot_role_flag boolean not null default false,
  market_momentum_score numeric(8,4),
  trend_summary text,
  recommended_attention_level text not null default 'watch' check (recommended_attention_level in (
    'watch',
    'investigate',
    'prioritize',
    'ignore'
  )),
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint market_trend_window_dates_are_ordered check (window_start_date <= window_end_date)
);

create unique index if not exists market_trends_natural_key_uidx
  on betty_workforce.market_trends (
    trend_window,
    window_start_date,
    window_end_date,
    coalesce(priority_sector, ''),
    coalesce(role_family, ''),
    coalesce(skill_name_normalized, '')
  );

create table if not exists betty_workforce.sentiment_signals (
  sentiment_signal_id uuid primary key default gen_random_uuid(),
  market_source_id uuid not null references betty_workforce.market_sources(market_source_id),
  market_company_id uuid references betty_workforce.market_companies(market_company_id),
  sentiment_source text,
  sentiment_topic text,
  sentiment_score numeric(5,4) check (sentiment_score >= -1 and sentiment_score <= 1),
  sentiment_label text not null check (sentiment_label in (
    'positive',
    'neutral',
    'negative',
    'mixed'
  )),
  sentiment_summary text,
  sentiment_evidence text,
  sentiment_confidence numeric(5,4) not null default 0.5000
    check (sentiment_confidence >= 0 and sentiment_confidence <= 1),
  employee_market_signal text,
  signal_strength text check (signal_strength in ('weak', 'medium', 'strong')),
  signal_freshness text check (signal_freshness in ('fresh', 'aging', 'stale')),
  raw_text text,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.ai_insights (
  ai_insight_id uuid primary key default gen_random_uuid(),
  market_trend_id uuid references betty_workforce.market_trends(market_trend_id),
  sector_classification_id uuid references betty_workforce.sector_classifications(sector_classification_id),
  market_demand_summary text,
  top_roles_by_sector jsonb not null default '[]'::jsonb,
  top_skills_by_sector jsonb not null default '[]'::jsonb,
  emerging_skills jsonb not null default '[]'::jsonb,
  declining_skills jsonb not null default '[]'::jsonb,
  talent_gap_signal text,
  reskilling_recommendation text,
  hiring_recommendation text check (hiring_recommendation in (
    'hire',
    'train',
    'redeploy',
    'monitor'
  )),
  sector_opportunity_summary text,
  risk_summary text,
  confidence_summary text,
  human_review_queue_item jsonb not null default '{}'::jsonb,
  data_quality_score numeric(5,4) check (data_quality_score >= 0 and data_quality_score <= 1),
  data_quality_issues text[] not null default array[]::text[],
  synthetic_data_flag boolean not null default false,
  synthetic_data_reason text,
  created_at timestamptz not null default now()
);

create table if not exists betty_workforce.human_reviews (
  human_review_id uuid primary key default gen_random_uuid(),
  sector_classification_id uuid references betty_workforce.sector_classifications(sector_classification_id),
  ai_insight_id uuid references betty_workforce.ai_insights(ai_insight_id),
  review_status text not null default 'pending' check (review_status in (
    'pending',
    'approved',
    'rejected',
    'needs more evidence'
  )),
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
  approved_for_public_module boolean not null default false,
  approved_for_internal_module boolean not null default false,
  created_at timestamptz not null default now(),
  constraint human_review_has_target check (
    sector_classification_id is not null or ai_insight_id is not null
  )
);

create index if not exists human_reviews_status_idx
  on betty_workforce.human_reviews (review_status);

create or replace view betty_workforce.market_trend_window_rollups as
with windows(trend_window, days_back) as (
  values
    ('7d'::text, 7),
    ('30d'::text, 30),
    ('90d'::text, 90)
)
select
  w.trend_window,
  current_date - w.days_back as window_start_date,
  current_date as window_end_date,
  coalesce(sc.priority_sector, mc.company_sector_tag, 'Other') as priority_sector,
  jp.role_family,
  jps.skill_id,
  jps.skill_name_normalized,
  count(distinct jp.job_posting_id)::integer as posting_count,
  count(distinct jp.market_company_id)::integer as unique_company_count,
  count(distinct jp.job_title_normalized)::integer as unique_role_count,
  count(jps.job_posting_skill_id)::integer as skill_mention_count,
  count(distinct jp.job_posting_id)::integer as sector_posting_count
from windows w
join betty_workforce.job_postings jp
  on jp.job_posted_date >= current_date - w.days_back
 and jp.job_posted_date <= current_date
left join betty_workforce.market_companies mc
  on mc.market_company_id = jp.market_company_id
left join betty_workforce.sector_classifications sc
  on sc.job_posting_id = jp.job_posting_id
left join betty_workforce.job_posting_skills jps
  on jps.job_posting_id = jp.job_posting_id
group by
  w.trend_window,
  w.days_back,
  coalesce(sc.priority_sector, mc.company_sector_tag, 'Other'),
  jp.role_family,
  jps.skill_id,
  jps.skill_name_normalized;

create or replace view betty_workforce.approved_market_insights as
select
  ai.ai_insight_id,
  ai.market_trend_id,
  ai.sector_classification_id,
  ai.market_demand_summary,
  ai.top_roles_by_sector,
  ai.top_skills_by_sector,
  ai.emerging_skills,
  ai.declining_skills,
  ai.talent_gap_signal,
  ai.reskilling_recommendation,
  ai.hiring_recommendation,
  ai.sector_opportunity_summary,
  ai.risk_summary,
  ai.confidence_summary,
  hr.review_status,
  hr.approved_for_public_module,
  hr.approved_for_internal_module,
  hr.reviewed_at
from betty_workforce.ai_insights ai
join betty_workforce.human_reviews hr
  on hr.ai_insight_id = ai.ai_insight_id
where hr.approved_for_public_module is true
  and hr.review_status = 'approved';

insert into betty_workforce.market_sources (
  source_name,
  source_type,
  source_country,
  source_region,
  extraction_method,
  source_confidence,
  provenance_notes,
  source_payload
) values
  (
    'LinkedIn Singapore synthetic seed',
    'synthetic seed',
    'SG',
    'Singapore-only',
    'synthetic seed',
    0.2500,
    'Release 1 placeholder until live LinkedIn or licensed data ingestion is operational.',
    '{"planned_source": "LinkedIn"}'::jsonb
  ),
  (
    'Singapore job portals synthetic seed',
    'synthetic seed',
    'SG',
    'Singapore-only',
    'synthetic seed',
    0.2500,
    'Release 1 placeholder for MyCareersFuture, JobStreet, Indeed, Ashby, Greenhouse, Lever, Wellfound, and employer-site captures.',
    '{"planned_sources": ["MyCareersFuture", "JobStreet", "Indeed", "Ashby", "Greenhouse", "Lever", "Wellfound", "employer site"]}'::jsonb
  )
on conflict do nothing;
