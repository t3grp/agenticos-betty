-- 105_drop_market_intelligence.sql
-- Market intelligence moved to the BEE-fed tables (job_postings,
-- m4_glassdoor_reviews, market_sources, ...). The Notion-synced
-- market_intelligence table was never populated in prod (0 rows when checked
-- 2026-10-10), its sync was never scheduled, and Ask Betty no longer searches
-- it. No views, foreign keys or functions depend on either table.
begin;

drop table if exists betty_workforce.market_intelligence_sync_state;
drop table if exists betty_workforce.market_intelligence;

commit;
