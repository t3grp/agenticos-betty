-- 107_reference_datasets_user_keys.sql
-- User datasets (docs/superpowers/plans/2026-10-14-slide-to-capability-needs.md).
-- reference_datasets only accepted the eight module keys (m1.name .. m8.name).
-- A second namespace, u.<slug>, holds datasets a person saves from Ask Betty
-- (an image of a table, a pasted list). The module datasets keep their own
-- schemas and readers; nothing reads a u.* row through them, because those
-- readers ask for their keys by name. Display data, not governed evidence.
--
-- The table is small, so the check is dropped and re-added in one step; the
-- lock timeout makes this fail fast instead of queuing behind a long read.

begin;

set local lock_timeout = '10s';

alter table betty_workforce.reference_datasets
  drop constraint if exists reference_datasets_dataset_key_check;

alter table betty_workforce.reference_datasets
  add constraint reference_datasets_dataset_key_check
  check (dataset_key ~ '^(m[1-8]|u)\.[a-z0-9-]+$');

commit;
