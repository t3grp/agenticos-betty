-- #263: structured fields from the KB document "Executive Insights - FY27
-- Strategy on a Page" (per business line revenue target, key programmes /
-- accounts, top capabilities). Narrative stays in kb_document; only the
-- structured fields live here. The source slide uses SEA - Singapore as its
-- example, so rows carry an explicit country_scope + scope_note.
-- Rows are loaded by scripts/load-fy27-strategy-on-a-page.mjs from the
-- checked-in data/fy27-strategy-on-a-page.json (content_hash provenance).

create table if not exists betty_workforce.fy27_business_line_strategy (
  country_scope char(2) not null check (country_scope in ('SG','TH','MY','ID')),
  business_line_code text not null,
  business_line_label text not null,
  display_order integer not null,
  revenue_target_text text not null,
  revenue_from_usd_m numeric,
  revenue_to_usd_m numeric,
  target_fiscal_year text,
  growth_multiple numeric,
  growth_yoy_pct numeric,
  context text,
  key_programmes text[] not null default '{}',
  key_accounts text[] not null default '{}',
  focus_areas text[] not null default '{}',
  top_capabilities text[] not null default '{}',
  risk_signal text,
  scope_note text not null,
  source_title text not null,
  source_kb_document_id uuid,
  source_content_hash text not null,
  source_locator text,
  loaded_at timestamptz not null default now(),
  primary key (country_scope, business_line_code)
);

comment on table betty_workforce.fy27_business_line_strategy is
  'Structured FY27 business-line strategy (Strategy on a Page). Source is a curated SG example, not a governed per-country target.';
