-- Idempotent re-statement of the course_capability_mappings shape introduced in
-- migration 005; must stay identical to 005 so neither definition drifts.
create table if not exists betty_workforce.course_capability_mappings (
  course_capability_mapping_id uuid primary key default gen_random_uuid(),
  course_id uuid not null references betty_workforce.courses(course_id) on delete cascade,
  capability_id uuid not null references betty_workforce.capabilities(capability_id),
  source_course_title text not null,
  source_session_title text,
  source_evidence_text text not null,
  mapping_confidence text not null check (mapping_confidence in ('high', 'medium', 'low')),
  mapping_rationale text not null,
  mapping_source text not null default 'rule_based'
    check (mapping_source in ('rule_based', 'llm_inferred', 'human_reviewed')),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  primary_mapping boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, capability_id, source_evidence_text)
);

create index if not exists idx_course_capability_mappings_course
  on betty_workforce.course_capability_mappings(course_id);
create index if not exists idx_course_capability_mappings_capability
  on betty_workforce.course_capability_mappings(capability_id);
