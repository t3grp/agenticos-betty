-- Knowledge-base collections get an explicit owner (#441). Ask Betty's KB
-- retrieval used to search every enabled collection in the database, so a
-- collection loaded into the wrong customer's database, or a future shared
-- database, would surface in another customer's answers. Every KB read now
-- filters on tenant_key = BETTY_TENANT_ID (lib/betty/tenant.ts).
--
-- Existing rows are backfilled to 'default', the key the app uses when
-- BETTY_TENANT_ID is unset, so stacks that do not set it see no change. A
-- stack that starts setting BETTY_TENANT_ID must first re-own its rows:
--   update betty_workforce.kb_collection set tenant_key = '<id>'
--    where tenant_key = 'default';
--
-- Slugs become unique per tenant instead of globally, so one customer's slug
-- can neither block nor reveal another customer's collection.

alter table betty_workforce.kb_collection
  add column if not exists tenant_key text not null default 'default';

alter table betty_workforce.kb_collection
  drop constraint if exists kb_collection_slug_key;

create unique index if not exists kb_collection_tenant_slug_key
  on betty_workforce.kb_collection (tenant_key, slug);
