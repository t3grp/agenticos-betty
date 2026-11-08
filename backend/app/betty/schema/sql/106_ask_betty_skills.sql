-- 106: Ask Betty skills (phase 1 of the skills design). A skill is a reviewed
-- SKILL.md playbook Ask Betty loads on demand. Built-in skills live in the repo;
-- this table holds each tenant's switch for them, and, for later phases, the
-- skills an admin installs or writes.
--
-- Betty runs one database per customer, but every row is stamped with
-- tenant_key and every read filters by it (lib/betty/tenant.ts), as the
-- knowledge base does, so a row loaded into the wrong database cannot leak.
--
-- Versions are immutable: publishing points the skill at a new version row,
-- rollback points it back. Nothing updates a version in place.
create table if not exists betty_workforce.ask_betty_skills (
  skill_id uuid primary key default gen_random_uuid(),
  tenant_key text not null default 'default',
  slug text not null,
  source text not null check (source in ('builtin', 'installed', 'custom')),
  status text not null default 'active'
    check (status in ('draft', 'pending_review', 'active', 'disabled', 'rejected')),
  enabled boolean not null default false,
  current_version_id uuid,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ask_betty_skills_tenant_slug_key unique (tenant_key, slug)
);

create table if not exists betty_workforce.ask_betty_skill_versions (
  version_id uuid primary key default gen_random_uuid(),
  skill_id uuid not null
    references betty_workforce.ask_betty_skills (skill_id) on delete cascade,
  tenant_key text not null default 'default',
  version integer not null check (version > 0),
  frontmatter jsonb not null,
  body text not null,
  content_hash text not null,
  validation_report jsonb not null default '{}'::jsonb,
  created_by text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint ask_betty_skill_versions_skill_version_key unique (skill_id, version)
);

create index if not exists ask_betty_skills_tenant_enabled_idx
  on betty_workforce.ask_betty_skills (tenant_key, enabled);

comment on table betty_workforce.ask_betty_skills is
  'Ask Betty skills per tenant: the switch for each built-in skill, and installed or custom skills. Built-in text lives in the repo, not here.';
comment on table betty_workforce.ask_betty_skill_versions is
  'Immutable versions of installed or custom Ask Betty skills.';
