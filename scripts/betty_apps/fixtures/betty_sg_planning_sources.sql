-- Synthetic sources only. Columns match existing importer queries and governance.ts.
create schema betty_workforce;
create table betty_workforce.world_tomorrow_requirement_sets (requirement_set_id int, country_scope text, time_horizon text, source_type text);
create table betty_workforce.world_tomorrow_skill_requirements (requirement_set_id int, priority_level text);
create table betty_workforce.action_planning_scenarios (country_scope text, reviewer_status text);
create table betty_workforce.fy27_business_line_strategy (country_scope text, business_line_code text);
create table betty_workforce.people_current (person_id text, country_code text, worker_type text, management_level text);
create table betty_workforce.learning_enrolments (person_id text, transaction_date date, learning_hours numeric);
create table betty_workforce.demand_roles (country_code text, priority text, aging_days numeric);
insert into betty_workforce.world_tomorrow_requirement_sets values (1,'SG','FY27','synthetic');
insert into betty_workforce.world_tomorrow_skill_requirements select 1,'Synthetic priority' from generate_series(1,5);
insert into betty_workforce.action_planning_scenarios select 'SG','Synthetic status' from generate_series(1,5);
insert into betty_workforce.fy27_business_line_strategy values ('SG','Synthetic business line');
insert into betty_workforce.people_current select 'private-person-'||i,'SG','employee',case when i <= 4 then 'Synthetic small' else 'Synthetic large' end from generate_series(1,9) i;
insert into betty_workforce.learning_enrolments select person_id,'2026-01-01',2 from betty_workforce.people_current;
insert into betty_workforce.demand_roles select 'SG','Synthetic large',20 from generate_series(1,10);
insert into betty_workforce.demand_roles select 'SG','Synthetic medium',10 from generate_series(1,5);
insert into betty_workforce.demand_roles select 'SG','Synthetic small',1 from generate_series(1,4);
