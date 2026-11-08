-- 092_official_statistics.sql
-- Official macro / labour-market statistics (MOM, SingStat DOS, Thailand NSO,
-- World Bank, IMF) mirrored from BEE `macro_observation` signals by the
-- bee-to-betty daily sync (scripts/bee-to-betty/normalize_bee.sql).
-- Reference data, not governed evidence: never counts toward readiness.
-- ASCII only.

create table if not exists betty_workforce.official_statistics (
  id             bigserial primary key,
  natural_key    text        not null unique,
  country_code   text        not null check (country_code ~ '^[A-Z]{2,3}$'),
  publisher      text        not null,
  source_name    text        not null,
  indicator      text        not null,
  indicator_label text,
  unit           text,
  period         text        not null,
  period_type    text        not null check (period_type in ('annual', 'quarterly', 'other')),
  period_start   date,
  value          numeric     not null,
  dimensions     jsonb       not null default '{}'::jsonb,
  source_url     text,
  review_state   text,
  bee_signal_id  uuid,
  observed_at    timestamptz,
  synced_at      timestamptz not null default now()
);

create index if not exists official_statistics_lookup
  on betty_workforce.official_statistics (country_code, source_name, indicator, period_start);

create index if not exists official_statistics_publisher
  on betty_workforce.official_statistics (country_code, publisher);

comment on table betty_workforce.official_statistics is
  'Official statistics from MOM, SingStat, Thailand NSO, World Bank and IMF, synced from BEE macro_observation signals. Display/context data, not governed evidence.';
