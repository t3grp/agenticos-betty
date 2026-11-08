-- 119_kb_note_source_kind.sql
-- Component comments (docs/superpowers/specs/2026-10-29-component-context-menu-design.md section 5)
-- are Knowledge Base documents in one source of a new kind, 'note': text
-- written inside Betty, with no upstream to sync from. This widens the
-- kb_source kind check. 033 declared the check inline, so Postgres named it
-- kb_source_kind_check.
-- Seeds nothing: the app creates the comments collection and its source on
-- the first comment, under the deployment's tenant key (lib/betty/tenant.ts).
begin;

alter table betty_workforce.kb_source
  drop constraint if exists kb_source_kind_check;

alter table betty_workforce.kb_source
  add constraint kb_source_kind_check
  check (kind in ('notion', 'file', 'url', 'note'));

commit;
