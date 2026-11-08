-- 063: close Missing data requests the live data already fulfils, and drop MY
-- (out of scope: SG/TH/ID only) from every request's country list.
-- Evidence per slug (prod, 2026-09-28):
--   m5-fy27-atp          atp_hc_fact loaded for SG/TH/ID (and live on M5).
--   m1-attrition-by-org  m1_attrition_retention_fact: SG/TH/ID by RP, management level, 3m vol/invol.
--   workday-extract      Workday headcount extract loaded (source_files employee_headcount).
--   wr0218-september     SEA Headcount Report (WR0218) as of 2026-09-14 loaded as the live baseline.
--   m6-m7-strategy       fy27_business_line_strategy loaded for SG; TH/ID tracked by c8-strategy-on-a-page-th-id.
-- Left open: people-key-crosswalk (0 rows), m1-ta-finance-tiles (no source),
-- m4-employee-reviews (no TH/ID reviews).
update betty_workforce.data_requests
   set status = 'closed', updated_at = now()
 where slug in (
   'm5-fy27-atp',
   'm1-attrition-by-org',
   'workday-extract',
   'wr0218-september',
   'm6-m7-strategy'
 )
   and status <> 'closed';

update betty_workforce.data_requests
   set countries = array_remove(countries, 'MY'), updated_at = now()
 where 'MY' = any(countries);

update betty_workforce.data_requests
   set title = 'Employee reviews (TH, ID)',
       description = 'Employee review exports for Thailand and Indonesia.',
       updated_at = now()
 where slug = 'm4-employee-reviews';
