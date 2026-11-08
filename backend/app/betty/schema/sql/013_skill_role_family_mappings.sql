create table if not exists betty_workforce.skill_role_family_mappings (
  skill_id uuid primary key references betty_workforce.skills(skill_id) on delete cascade,
  skill_name text not null,
  primary_role_family text not null,
  secondary_role_families text[] not null default '{}'::text[],
  mapping_confidence text not null check (mapping_confidence in ('high', 'medium', 'low')),
  review_status text not null check (review_status in ('approved', 'pending')),
  mapping_rationale text not null,
  observed_holder_distribution jsonb not null default '[]'::jsonb,
  market_role_distribution jsonb not null default '[]'::jsonb,
  mapping_source text not null default 'llm',
  llm_prompt_version text not null,
  source_batch_id text,
  mapped_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists skill_role_family_mappings_primary_idx
  on betty_workforce.skill_role_family_mappings (primary_role_family, mapping_confidence);

create index if not exists skill_role_family_mappings_prompt_idx
  on betty_workforce.skill_role_family_mappings (llm_prompt_version, mapped_at desc);
