-- Invented SG preference and suppression boundaries; no live data.
insert into betty_workforce.m1_attrition_retention_fact
(country, reinvention_partner, management_level_group, headcount, sheet_name, source_row_number)
values (' Singapore ', 'canonical', 'four', 4, 'test', 1),
('Singapore', 'canonical', 'five', 5, 'test', 2),
('SG', 'code-only', 'five', 90, 'test', 3),
('Thailand', 'excluded', 'five', 90, 'test', 4),
('TH', 'excluded', 'five', 90, 'test', 5);
insert into betty_workforce.source_files values ('00000000-0000-0000-0000-000000000001','synthetic','m1_oaob_attrition');
insert into betty_workforce.m1_oaob_hiring_fact(country,status,hire_type,sheet_name,source_row_number,source_file_id)
select c, s, 'test', 'test', n, '00000000-0000-0000-0000-000000000001'::uuid
from (values ('SG'),('Thailand'),('TH')) countries(c)
cross join (values ('four',4),('five',5)) sizes(s,size)
cross join lateral generate_series(1,size) n;
insert into betty_workforce.reference_datasets(country_code,dataset_key,version,payload)
values ('SG','m1.ai-maturity-assessment',1,'{"dimensions":[{"key":"synthetic","currentLevel":2}]}'),
('TH','m1.ai-maturity-assessment',1,'{"dimensions":[{"key":"excluded","currentLevel":3}]}');
