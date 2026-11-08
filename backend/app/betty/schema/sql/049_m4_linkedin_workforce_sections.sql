-- #261: remaining LinkedIn Talent Insights country-report sections for M1/M4.
--
-- m4_workforce_locations  one row per location per report: workforce by
--                         location (employees, 1y growth, 1y hires, share),
--                         12-month hires/departures by location, and
--                         attrition by location.
-- m4_workforce_trend      one row per report: "How has this workforce trended
--                         over time?" (employees, 6m/1y growth, top and
--                         fastest-growing functions) and "How have hires and
--                         departures trended over time?" (totals plus the
--                         top hire-source / departure-destination companies).
--
-- Rows hang off the same m4_market_ingestion_batches row as the rest of the
-- LinkedIn report (on delete cascade), carry their own approval_status, and
-- keep sensitive_payload_redacted = true like the other M4 tables. Readers
-- require both the row and its batch to be 'approved' (HITL review).
--
-- The batches table comes from root db/migrations/018 (applied by
-- scripts/load-m4-market-intelligence.ts). On a database without it this
-- migration is a no-op, and the loader re-applies it after 018.

do $$
begin
  if to_regclass('betty_workforce.m4_market_ingestion_batches') is null then
    raise notice '049: m4_market_ingestion_batches missing; skipping M4 LinkedIn section tables';
    return;
  end if;

  create table if not exists betty_workforce.m4_workforce_locations (
    m4_workforce_location_id uuid primary key default gen_random_uuid(),
    m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
    country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
    location_name text not null,
    location_type text,
    rank_order integer not null default 0,
    employee_count integer,
    employee_share numeric(8,4),
    one_year_growth_rate numeric(10,4),
    one_year_hire_count integer,
    departure_count integer,
    hire_count integer,
    hire_departure_ratio numeric(10,2),
    net_change integer,
    attrition_rate numeric(8,4),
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

  create unique index if not exists m4_workforce_locations_natural_uidx
    on betty_workforce.m4_workforce_locations (
      country_code,
      lower(location_name),
      source_file_name,
      as_of_date
    );

  create index if not exists m4_workforce_locations_batch_idx
    on betty_workforce.m4_workforce_locations (m4_batch_id);

  create table if not exists betty_workforce.m4_workforce_trend (
    m4_workforce_trend_id uuid primary key default gen_random_uuid(),
    m4_batch_id uuid not null references betty_workforce.m4_market_ingestion_batches(m4_batch_id) on delete cascade,
    country_code char(2) not null check (country_code in ('SG', 'MY', 'ID', 'TH')),
    employee_count integer,
    six_month_growth_rate numeric(10,4),
    one_year_growth_rate numeric(10,4),
    hire_count integer,
    departure_count integer,
    net_change integer,
    top_functions jsonb not null default '[]'::jsonb,
    fastest_growing_functions jsonb not null default '[]'::jsonb,
    top_hire_sources jsonb not null default '[]'::jsonb,
    top_departure_destinations jsonb not null default '[]'::jsonb,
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

  create unique index if not exists m4_workforce_trend_natural_uidx
    on betty_workforce.m4_workforce_trend (country_code, source_file_name, as_of_date);

  create index if not exists m4_workforce_trend_batch_idx
    on betty_workforce.m4_workforce_trend (m4_batch_id);
end
$$;
