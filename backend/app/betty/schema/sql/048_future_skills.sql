-- #262: normalise the SEA FY27 Future Skills dashboard / Skills Intelligence
-- Dataset and the SG FY27 7 Reinvention Partners Skills View into SQL so M6/M7
-- can read skill priorities and account-level demand instead of a static seed.
-- Rows are written by scripts/load-future-skills.ts (idempotent per source_key).
-- The sources are indicative strategy dashboards (HTML exports), not governed
-- Workday/DDSS facts: nothing here is fabricated, and fields the sources do not
-- carry (taxonomy L1-L4 codes, deal values) are not invented.

create table if not exists betty_workforce.future_skills_source (
  source_key text primary key,
  label text not null,
  original_file_name text not null,
  kb_source_id uuid,
  snapshot_label text not null,
  as_of date,
  disclaimer text,
  loaded_at timestamptz not null default now()
);
comment on table betty_workforce.future_skills_source is
  'One row per future-skills source dashboard. kb_source_id links to betty_workforce.kb_source when the original file was uploaded to the knowledge base (no FK: KB rows may be re-created).';

create table if not exists betty_workforce.future_skills_account (
  source_key text not null references betty_workforce.future_skills_source(source_key) on delete cascade,
  account_name text not null,
  country_code text not null check (country_code in ('SG','MY','ID','TH','PH','VN')),
  cluster text not null check (cluster in ('HPS','BiG','MNC')),
  open_roles integer not null default 0 check (open_roles >= 0),
  gap_pct numeric(5,2) check (gap_pct is null or (gap_pct >= 0 and gap_pct <= 100)),
  reinvention_partners text[] not null default '{}',
  primary key (source_key, account_name)
);
comment on column betty_workforce.future_skills_account.gap_pct is
  'Supply gap % from the source snapshot; null where the source shows N/A (not zero).';

-- Ranked skill lists per scope. scope_kind/scope_key identify the lens the
-- source presents (country, Reinvention Partner, industry cluster, account).
-- dimension: lead = leadership & C-suite, ap27 = AP27 aspirational delivery,
-- pipe = logged FY27 demand pipeline, soft = communication & capability.
create table if not exists betty_workforce.future_skills_skill (
  source_key text not null references betty_workforce.future_skills_source(source_key) on delete cascade,
  scope_kind text not null check (scope_kind in ('country','reinvention_partner','cluster','account')),
  scope_key text not null,
  dimension text not null check (dimension in ('lead','ap27','pipe','soft')),
  skill_rank integer not null check (skill_rank > 0),
  skill text not null,
  revenue_band text check (revenue_band in ('XL','L','M','S')),
  primary key (source_key, scope_kind, scope_key, dimension, skill_rank)
);
create index if not exists future_skills_skill_scope_idx
  on betty_workforce.future_skills_skill (scope_kind, scope_key, dimension);

-- Account x Reinvention Partner x skill x revenue badge (the dashboard's
-- "Navigate" drill-down), with the per-account role demand and gap.
create table if not exists betty_workforce.future_skills_account_skill (
  source_key text not null references betty_workforce.future_skills_source(source_key) on delete cascade,
  reinvention_partner text not null,
  dimension text not null check (dimension in ('ap27','pipe')),
  skill_rank integer not null check (skill_rank > 0),
  skill text not null,
  revenue_band text not null check (revenue_band in ('XL','L','M','S')),
  account_name text not null,
  cluster text not null check (cluster in ('HPS','BiG','MNC')),
  open_roles integer not null default 0 check (open_roles >= 0),
  gap_pct numeric(5,2) check (gap_pct is null or (gap_pct >= 0 and gap_pct <= 100)),
  primary key (source_key, reinvention_partner, dimension, skill_rank, account_name)
);
create index if not exists future_skills_account_skill_account_idx
  on betty_workforce.future_skills_account_skill (account_name);
