alter table betty_workforce.m4_market_ingestion_batches
  drop constraint if exists m4_market_ingestion_batches_source_family_check;

alter table betty_workforce.m4_market_ingestion_batches
  add constraint m4_market_ingestion_batches_source_family_check check (source_family in (
    'linkedin_talent_insights',
    'michaelpage_talent_trends',
    'talent_dashboard_reference',
    'ddss_competitor_watch',
    'glassdoor_reviews',
    'other'
  ));

create table if not exists betty_workforce.m4_glassdoor_reviews (
  m4_glassdoor_review_id uuid primary key default gen_random_uuid(),
  m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
  country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
  review_id text not null,
  review_datetime timestamptz not null,
  company_name text not null,
  location text not null,
  job_title text,
  is_current_job boolean,
  length_of_employment_years numeric(8,2),
  language_code text,
  summary text,
  pros text,
  cons text,
  advice text,
  rating_overall numeric(4,2) not null check (rating_overall between 1 and 5),
  rating_work_life_balance numeric(4,2) check (rating_work_life_balance between 1 and 5),
  rating_culture_and_values numeric(4,2) check (rating_culture_and_values between 1 and 5),
  rating_diversity_and_inclusion numeric(4,2) check (rating_diversity_and_inclusion between 1 and 5),
  rating_career_opportunities numeric(4,2) check (rating_career_opportunities between 1 and 5),
  rating_compensation_and_benefits numeric(4,2) check (rating_compensation_and_benefits between 1 and 5),
  rating_senior_leadership numeric(4,2) check (rating_senior_leadership between 1 and 5),
  rating_business_outlook text,
  rating_ceo text,
  rating_recommend_to_friend text,
  review_url text,
  source_actor text,
  source_run_id text,
  source_dataset_id text,
  source_sort text,
  source_file_name text not null,
  as_of_date date not null,
  approval_status text not null default 'review_required' check (approval_status in (
    'review_required',
    'approved',
    'rejected'
  )),
  created_at timestamptz not null default now()
);

create unique index if not exists m4_glassdoor_reviews_natural_uidx
  on betty_workforce.m4_glassdoor_reviews (
    review_id,
    source_file_name
  );

create index if not exists m4_glassdoor_reviews_country_date_idx
  on betty_workforce.m4_glassdoor_reviews (
    country_code,
    review_datetime desc
  );
