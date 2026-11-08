-- 065: Betty has no geo restrictions. Restore MY on the data requests 063
-- removed it from, and the MY wording on the employee-reviews request.
update betty_workforce.data_requests
   set countries = array_append(countries, 'MY'), updated_at = now()
 where slug in (
   'people-key-crosswalk',
   'm1-attrition-by-org',
   'm5-fy27-atp',
   'm1-ta-finance-tiles',
   'm4-employee-reviews',
   'workday-extract',
   'm6-m7-strategy',
   'wr0218-september'
 )
   and not ('MY' = any(countries));

update betty_workforce.data_requests
   set title = 'Employee reviews (TH, MY, ID)',
       description = 'Employee review exports for Thailand, Malaysia and Indonesia.',
       updated_at = now()
 where slug = 'm4-employee-reviews';
