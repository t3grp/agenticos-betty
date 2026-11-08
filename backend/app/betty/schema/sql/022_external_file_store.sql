create schema if not exists betty_external;

create table if not exists betty_external.ext_source_file (
  source_file_id text primary key,
  source_name text not null,
  country_scope text not null check (country_scope in ('SEA', 'SG', 'TH', 'MY', 'ID')),
  source_type text not null check (source_type in ('accenture_country_report', 'market_sentiment_report', 'employee_review_export', 'dashboard_baseline')),
  media_type text not null,
  source_uri text not null,
  sha256 text,
  as_of_date date,
  classification text not null default 'medium' check (classification in ('critical', 'medium', 'public')),
  provenance_note text not null,
  extracted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists betty_external.ext_extracted_table (
  extracted_table_id text primary key,
  source_file_id text not null references betty_external.ext_source_file(source_file_id) on delete cascade,
  table_label text not null,
  page_number integer,
  sheet_name text,
  row_count integer,
  column_names text[] not null default '{}',
  extraction_method text not null,
  table_payload jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists betty_external.ext_metric (
  metric_id text primary key,
  source_file_id text not null references betty_external.ext_source_file(source_file_id) on delete cascade,
  extracted_table_id text references betty_external.ext_extracted_table(extracted_table_id) on delete set null,
  metric_key text not null,
  metric_label text not null,
  metric_value numeric,
  metric_text text,
  unit text,
  segment_label text,
  country_scope text not null check (country_scope in ('SEA', 'SG', 'TH', 'MY', 'ID')),
  as_of_date date,
  provenance_cell text,
  created_at timestamptz not null default now()
);

create table if not exists betty_external.ext_chart_series (
  chart_series_id text primary key,
  source_file_id text not null references betty_external.ext_source_file(source_file_id) on delete cascade,
  extracted_table_id text references betty_external.ext_extracted_table(extracted_table_id) on delete set null,
  chart_key text not null,
  chart_label text not null,
  series_label text not null,
  x_label text not null,
  y_value numeric,
  y_text text,
  unit text,
  sort_order integer not null default 0,
  provenance_cell text,
  created_at timestamptz not null default now()
);

create index if not exists ext_source_file_country_idx on betty_external.ext_source_file(country_scope);
create index if not exists ext_extracted_table_source_idx on betty_external.ext_extracted_table(source_file_id);
create index if not exists ext_metric_source_idx on betty_external.ext_metric(source_file_id);
create index if not exists ext_metric_lookup_idx on betty_external.ext_metric(country_scope, metric_key);
create index if not exists ext_chart_series_lookup_idx on betty_external.ext_chart_series(source_file_id, chart_key, sort_order);
