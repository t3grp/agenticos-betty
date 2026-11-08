create table if not exists betty_workforce.m4_market_ingestion_batches (
  m4_batch_id uuid primary key default gen_random_uuid(),
  source_name text not null,
  source_file_name text not null,
  source_family text not null check (source_family in (
    'linkedin_talent_insights',
    'michaelpage_talent_trends',
    'talent_dashboard_reference',
    'ddss_competitor_watch',
    'other'
  )),
  source_country char(2) check (source_country in ('SG', 'MY', 'ID', 'TH')),
  as_of_date date not null,
  source_version text not null default 'm4-2026-v1',
  source_checksum text,
  raw_record_count integer not null default 0,
  loaded_record_count integer not null default 0,
  dropped_record_count integer not null default 0,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint m4_market_ingestion_batches_no_silent_drops check (dropped_record_count = 0)
);

create unique index if not exists m4_market_ingestion_batches_source_uidx
  on betty_workforce.m4_market_ingestion_batches (
    lower(source_file_name),
    source_family,
    coalesce(source_country, '__'),
    as_of_date,
    source_version
  );

create table if not exists betty_workforce.m4_country_metrics (
  m4_country_metric_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  employee_count integer,
  hire_count integer,
  departure_count integer,
  attrition_rate numeric(8,4),
  open_job_count integer,
  one_year_growth_rate numeric(8,4),
  net_change integer,
  median_experience_years numeric(8,2),
  metric_payload jsonb not null default '{}'::jsonb,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_country_metrics_natural_uidx
  on betty_workforce.m4_country_metrics (
    country_code,
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_talent_flow (
  m4_talent_flow_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  company_name text not null,
  flow_direction text not null check (flow_direction in ('winning_from', 'losing_to')),
  flow_count integer not null,
  net_change integer not null default 0,
  sector_tag text not null check (sector_tag in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC',
    'Other'
  )),
  sector_confidence numeric(5,4) not null default 0.5000,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_talent_flow_natural_uidx
  on betty_workforce.m4_talent_flow (
    country_code,
    lower(company_name),
    flow_direction,
    sector_tag,
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_ranked_signals (
  m4_ranked_signal_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  signal_type text not null check (signal_type in ('skill', 'school', 'title', 'function', 'industry')),
  label text not null,
  value_count integer not null,
  rank_order integer not null,
  sector_tag text,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_ranked_signals_natural_uidx
  on betty_workforce.m4_ranked_signals (
    country_code,
    signal_type,
    lower(label),
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_sentiment_signals (
  m4_sentiment_signal_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  sentiment_topic text not null,
  metric_label text not null,
  metric_value numeric(8,4) not null,
  denominator_label text not null,
  reason_category text,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_sentiment_signals_natural_uidx
  on betty_workforce.m4_sentiment_signals (
    country_code,
    sentiment_topic,
    lower(metric_label),
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_competitor_watch (
  m4_competitor_watch_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  competitor_name text not null,
  sector_tag text not null check (sector_tag in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC',
    'Other'
  )),
  talent_flow_share numeric(8,4),
  evp_summary text,
  demand_overlap_count integer not null default 0,
  boolean_search text,
  sensitive_payload_redacted boolean not null default true,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_competitor_watch_natural_uidx
  on betty_workforce.m4_competitor_watch (
    country_code,
    lower(competitor_name),
    sector_tag,
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_tension_scores (
  m4_tension_score_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  sector_tag text not null check (sector_tag in (
    'Health & Public Service',
    'MNC Clients',
    'Banking-Insurance-GLC',
    'Other'
  )),
  skill_category text not null,
  recruiting_urgency_score integer not null check (recruiting_urgency_score between 0 and 100),
  poaching_intensity_score integer not null check (poaching_intensity_score between 0 and 100),
  tension_score integer not null check (tension_score between 0 and 100),
  action_horizon text not null check (action_horizon in ('immediate', '90-day', 'strategic', 'watch')),
  recommended_action text not null,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  source_file_name text not null,
  as_of_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists m4_tension_scores_natural_uidx
  on betty_workforce.m4_tension_scores (
    country_code,
    sector_tag,
    lower(skill_category),
    source_file_name,
    as_of_date
  );

create table if not exists betty_workforce.m4_chart_truth_manifests (
  chart_id text primary key,
  question text not null,
  source_fields text[] not null,
  transformation text not null,
  aggregation text not null,
  denominator text not null,
  unit text not null,
  filter_scope text not null,
  chart_type text not null,
  sort_order text not null,
  color_meaning text not null,
  sensitivity_rule text not null,
  provenance_source text not null,
  critique_status text not null default 'passed' check (critique_status in ('passed', 'needs_amendment')),
  amended_notes text,
  updated_at timestamptz not null default now()
);

create table if not exists betty_workforce.m4_hitl_reviews (
  m4_hitl_review_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  target_table text not null,
  target_record_id uuid,
  review_status text not null default 'review_required' check (review_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now()
);

create index if not exists m4_hitl_reviews_status_idx
  on betty_workforce.m4_hitl_reviews (review_status, target_table);

alter table betty_workforce.m4_country_metrics
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

alter table betty_workforce.m4_talent_flow
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

alter table betty_workforce.m4_ranked_signals
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

alter table betty_workforce.m4_sentiment_signals
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

alter table betty_workforce.m4_competitor_watch
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

alter table betty_workforce.m4_tension_scores
  add column if not exists approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  ));

create or replace view betty_workforce.m4_live_market_payload as
select
  'country_metric' as record_type,
  cm.m4_country_metric_id as record_id,
  cm.country_code,
  null::text as sector_tag,
  cm.source_file_name,
  cm.as_of_date,
  jsonb_build_object(
    'employee_count', cm.employee_count,
    'hire_count', cm.hire_count,
    'attrition_rate', cm.attrition_rate,
    'open_job_count', cm.open_job_count,
    'one_year_growth_rate', cm.one_year_growth_rate,
    'net_change', cm.net_change,
    'median_experience_years', cm.median_experience_years
  ) as payload
from betty_workforce.m4_country_metrics cm
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and cm.approval_status = 'approved'
union all
select
  'talent_flow',
  tf.m4_talent_flow_id,
  tf.country_code,
  tf.sector_tag,
  tf.source_file_name,
  tf.as_of_date,
  to_jsonb(tf) - 'm4_talent_flow_id' - 'm4_batch_id' - 'approval_status'
from betty_workforce.m4_talent_flow tf
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and tf.approval_status = 'approved'
union all
select
  'ranked_signal',
  rs.m4_ranked_signal_id,
  rs.country_code,
  rs.sector_tag,
  rs.source_file_name,
  rs.as_of_date,
  to_jsonb(rs) - 'm4_ranked_signal_id' - 'm4_batch_id' - 'approval_status'
from betty_workforce.m4_ranked_signals rs
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and rs.approval_status = 'approved'
union all
select
  'sentiment',
  ss.m4_sentiment_signal_id,
  ss.country_code,
  null::text,
  ss.source_file_name,
  ss.as_of_date,
  to_jsonb(ss) - 'm4_sentiment_signal_id' - 'm4_batch_id' - 'approval_status'
from betty_workforce.m4_sentiment_signals ss
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and ss.approval_status = 'approved'
union all
select
  'competitor_watch',
  cw.m4_competitor_watch_id,
  cw.country_code,
  cw.sector_tag,
  cw.source_file_name,
  cw.as_of_date,
  to_jsonb(cw) - 'm4_competitor_watch_id' - 'm4_batch_id' - 'approval_status'
from betty_workforce.m4_competitor_watch cw
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and cw.approval_status = 'approved'
union all
select
  'tension_score',
  ts.m4_tension_score_id,
  ts.country_code,
  ts.sector_tag,
  ts.source_file_name,
  ts.as_of_date,
  to_jsonb(ts) - 'm4_tension_score_id' - 'm4_batch_id' - 'approval_status'
from betty_workforce.m4_tension_scores ts
join betty_workforce.m4_market_ingestion_batches b using (m4_batch_id)
where b.approval_status = 'approved'
  and ts.approval_status = 'approved';
