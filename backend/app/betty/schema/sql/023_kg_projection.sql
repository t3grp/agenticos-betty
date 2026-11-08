create schema if not exists betty_kg;

create table if not exists betty_kg.kg_node (
  node_id text primary key,
  node_type text not null check (node_type in ('batch', 'source', 'metric', 'chart', 'file')),
  label text not null,
  summary text not null,
  country_scope text,
  source_table text not null,
  source_id text not null,
  provenance_path_id text not null,
  payload jsonb not null default '{}'::jsonb,
  refreshed_at timestamptz not null default now()
);

create table if not exists betty_kg.kg_edge (
  edge_id text primary key,
  source_node_id text not null references betty_kg.kg_node(node_id) on delete cascade,
  target_node_id text not null references betty_kg.kg_node(node_id) on delete cascade,
  edge_type text not null check (edge_type in ('contains', 'supports', 'derived_from', 'promoted_from')),
  label text not null,
  provenance_path_id text not null,
  payload jsonb not null default '{}'::jsonb,
  refreshed_at timestamptz not null default now()
);

create table if not exists betty_kg.kg_refresh_audit (
  refresh_id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'completed', 'failed')),
  node_count integer not null default 0,
  edge_count integer not null default 0,
  detail jsonb not null default '{}'::jsonb
);

create index if not exists kg_node_country_idx on betty_kg.kg_node(country_scope);
create index if not exists kg_node_source_idx on betty_kg.kg_node(source_table, source_id);
create index if not exists kg_node_provenance_idx on betty_kg.kg_node(provenance_path_id);
create index if not exists kg_edge_source_idx on betty_kg.kg_edge(source_node_id);
create index if not exists kg_edge_target_idx on betty_kg.kg_edge(target_node_id);
