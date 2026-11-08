-- Additive, provider-neutral foundation for issue #672.
-- This migration records reported fundamentals only. No price feed, task,
-- credential, raw source payload or production registration is enabled here.

create table if not exists betty_workforce.fin_issuers (
  issuer_id text primary key check (issuer_id in ('acn', 'ibm', 'ctsh')),
  ticker text not null unique,
  cik char(10) not null unique check (cik ~ '^0*[0-9]{1,10}$'),
  display_name text not null,
  security_class text not null,
  listed_exchanges text[] not null,
  provider_instrument_ids text[] not null default '{}'
);

insert into betty_workforce.fin_issuers
  (issuer_id, ticker, cik, display_name, security_class, listed_exchanges, provider_instrument_ids)
values
  ('acn', 'ACN', '0001467373', 'Accenture plc', 'Class A ordinary shares', array['NYSE'], '{}'),
  ('ibm', 'IBM', '0000051143', 'International Business Machines Corporation', 'Common stock', array['NYSE'], '{}'),
  ('ctsh', 'CTSH', '0001058290', 'Cognizant Technology Solutions Corporation', 'Class A common stock', array['Nasdaq'], '{}')
on conflict (issuer_id) do nothing;

create table if not exists betty_workforce.fin_refresh_runs (
  run_id text primary key check (length(run_id) between 1 and 128),
  input_sha256 char(64) not null check (input_sha256 ~ '^[A-Fa-f0-9]{64}$'),
  run_status text not null check (run_status in ('running', 'complete', 'partial', 'failed')),
  started_at timestamptz not null,
  completed_at timestamptz,
  issuer_count integer not null check (issuer_count between 0 and 3),
  provider_dispatches integer not null default 0 check (provider_dispatches = 0),
  fixture_bytes_processed bigint not null default 0 check (fixture_bytes_processed between 0 and 67108864),
  paid_cost_usd numeric(12, 4) not null default 0 check (paid_cost_usd = 0)
);

create table if not exists betty_workforce.fin_fact_revisions (
  issuer_id text not null references betty_workforce.fin_issuers (issuer_id),
  concept text not null check (concept in (
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'SalesRevenueNet',
    'OperatingIncomeLoss',
    'NetIncomeLoss'
  )),
  fiscal_year integer not null check (fiscal_year between 1900 and 2200),
  period_start date not null,
  period_end date not null,
  annual_days integer not null check (annual_days between 350 and 380),
  form text not null check (form in ('10-K', '10-K/A')),
  filed_at date not null,
  accession_number text not null check (length(accession_number) between 1 and 40),
  currency char(3) not null check (currency = 'USD'),
  fact_value numeric not null,
  source_payload_sha256 char(64) not null check (source_payload_sha256 ~ '^[A-Fa-f0-9]{64}$'),
  recorded_at timestamptz not null default now(),
  primary key (issuer_id, concept, form, accession_number, period_start, period_end),
  check (period_end >= period_start)
);

create index if not exists fin_fact_revisions_current_lookup_idx
  on betty_workforce.fin_fact_revisions
  (issuer_id, concept, period_end desc, period_start desc, filed_at desc, accession_number desc);

create table if not exists betty_workforce.fin_revenue_concept_selections (
  issuer_id text not null references betty_workforce.fin_issuers (issuer_id),
  period_start date not null,
  period_end date not null,
  concept text not null check (concept in (
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'SalesRevenueNet'
  )),
  selected_run_id text not null references betty_workforce.fin_refresh_runs (run_id),
  selected_at timestamptz not null,
  primary key (issuer_id, period_start, period_end),
  check (period_end >= period_start)
);

create or replace view betty_workforce.fin_current_facts as
with latest_revisions as (
  select distinct on (issuer_id, concept, period_start, period_end) *
  from betty_workforce.fin_fact_revisions
  order by issuer_id, concept, period_start, period_end, filed_at desc, (form = '10-K/A') desc, accession_number desc
),
selected_revisions as (
  select revision.*
  from latest_revisions revision
  left join betty_workforce.fin_revenue_concept_selections selection
    on selection.issuer_id = revision.issuer_id
   and selection.period_start = revision.period_start
   and selection.period_end = revision.period_end
  where revision.concept not in (
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'SalesRevenueNet'
  )
  or revision.concept = selection.concept
),
ranked_periods as (
  select issuer_id, period_start, period_end,
         row_number() over (partition by issuer_id order by period_end desc, period_start desc) as period_rank
  from (
    select distinct issuer_id, period_start, period_end
    from selected_revisions
  ) periods
)
select selected_revisions.*
from selected_revisions
join ranked_periods using (issuer_id, period_start, period_end)
where period_rank <= 4;

create table if not exists betty_workforce.fin_source_outcomes (
  run_id text not null references betty_workforce.fin_refresh_runs (run_id),
  issuer_id text not null references betty_workforce.fin_issuers (issuer_id),
  outcome text not null check (outcome in ('complete', 'failed')),
  error_code text check (error_code in (
    'identity_mismatch',
    'invalid_payload',
    'payload_too_large',
    'parser_conflict',
    'unsupported_issuer',
    'persistence_failed'
  )),
  source_payload_sha256 char(64) check (
    source_payload_sha256 is null or source_payload_sha256 ~ '^[A-Fa-f0-9]{64}$'
  ),
  fact_count integer not null default 0 check (fact_count between 0 and 12),
  recorded_at timestamptz not null default now(),
  primary key (run_id, issuer_id),
  check ((outcome = 'complete' and error_code is null) or outcome = 'failed')
);
