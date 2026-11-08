-- 068 (#341): Missing data requests after the 2026-09-29 data check.
-- 1. No geo restrictions: the 062-seeded client-data requests were seeded
--    {SG,TH,ID} before MY came back into scope; 065 only restored MY on the
--    requests 063 had touched. Add MY to every remaining request.
-- 2. c12-demand-growth is fulfilled: prod has two dated DDSS snapshots
--    (source_files ddss_demand, 2026-06-15 and 2026-09-14), and M2.4 Demand
--    growth now reads them.
-- 3. m1-ta-finance-tiles: SG campus yield, offer acceptance and cost per hire
--    are loaded (m1_oaob_*, OAOB 2026-06-09) and live on M1. Only TH/MY/ID
--    remain open.
update betty_workforce.data_requests
   set countries = array_append(countries, 'MY'), updated_at = now()
 where slug in (
   'c1-revenue-by-business-line',
   'c2-talent-investment-budget',
   'c4-residency-pass-type',
   'c6-lever-owners-and-mix',
   'c9-5s-skill-implications',
   'c10-decision-log',
   'c11-automation-bot-lever',
   'c12-demand-growth',
   'c15-labour-market-statistics',
   'pre-flight-risk-index'
 )
   and not ('MY' = any(countries));

update betty_workforce.data_requests
   set countries = array_append(countries, 'MY'),
       title = 'FY27 strategy on a page (TH, MY, ID)',
       description = 'FY27 strategy on a page for Thailand, Malaysia and Indonesia (SG is already loaded), used for M1 key sectors and M7 country ambitions.',
       updated_at = now()
 where slug = 'c8-strategy-on-a-page-th-id'
   and not ('MY' = any(countries));

update betty_workforce.data_requests
   set status = 'closed', updated_at = now()
 where slug = 'c12-demand-growth'
   and status <> 'closed';

update betty_workforce.data_requests
   set countries = array_remove(countries, 'SG'), updated_at = now()
 where slug = 'm1-ta-finance-tiles'
   and 'SG' = any(countries);
