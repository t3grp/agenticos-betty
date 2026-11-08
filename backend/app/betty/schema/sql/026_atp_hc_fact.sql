alter table if exists betty_workforce.source_files
  drop constraint if exists source_files_source_family_check;

alter table if exists betty_workforce.source_files
  add constraint source_files_source_family_check check (source_family in (
    'employee_headcount',
    'contingent_workforce',
    'skills_specialisations',
    'learning_activity',
    'ddss_demand',
    'atp_hc_fact',
    'm1_oaob_attrition'
  ));

create table if not exists betty_workforce.atp_hc_fact (
  id serial primary key,
  country varchar(100) not null,
  org_unit_3 varchar(200),
  management_level varchar(50),
  metric_name varchar(100) not null,
  fy25 numeric,
  fy26 numeric,
  fy27 numeric,
  source_file_id uuid references betty_workforce.source_files(source_file_id),
  created_at timestamptz not null default now()
);

create index if not exists atp_hc_fact_country_idx
  on betty_workforce.atp_hc_fact (country);
create index if not exists atp_hc_fact_metric_idx
  on betty_workforce.atp_hc_fact (metric_name);
create index if not exists atp_hc_fact_country_metric_idx
  on betty_workforce.atp_hc_fact (country, metric_name);

create or replace view betty_workforce.atp_reconciliation as
select
  country,
  round(sum(fy27) filter (where metric_name = 'Ending FTE'), 0)::int as ending_fte_fy27,
  round(sum(fy26) filter (where metric_name = 'Ending FTE'), 0)::int as ending_fte_fy26
from betty_workforce.atp_hc_fact
where management_level = 'Total'
group by country
order by country;
