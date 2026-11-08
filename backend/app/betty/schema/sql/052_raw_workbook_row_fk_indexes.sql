-- Index every foreign key that references raw_workbook_rows.
--
-- None of these 21 FK columns had an index, so each delete from
-- raw_workbook_rows seq-scanned every referencing table (person_skills,
-- learning_enrolments, people ... ~1.2 GB). A 1.2k-row OAOB reload ran for
-- 17+ minutes on 2026-09-25 and blocked a deploy migration's ALTER.
--
-- IF NOT EXISTS: prod was pre-indexed with CREATE INDEX CONCURRENTLY, so
-- this is a no-op there and only builds indexes on fresh databases.

create index if not exists specialisations_source_row_id_idx on betty_workforce.specialisations (source_row_id);
create index if not exists org_units_source_row_id_idx on betty_workforce.org_units (source_row_id);
create index if not exists people_source_row_id_idx on betty_workforce.people (source_row_id);
create index if not exists skills_source_row_id_idx on betty_workforce.skills (source_row_id);
create index if not exists person_skills_source_row_id_idx on betty_workforce.person_skills (source_row_id);
create index if not exists person_specialisations_source_row_id_idx on betty_workforce.person_specialisations (source_row_id);
create index if not exists courses_source_row_id_idx on betty_workforce.courses (source_row_id);
create index if not exists learning_sessions_source_row_id_idx on betty_workforce.learning_sessions (source_row_id);
create index if not exists learning_enrolments_source_row_id_idx on betty_workforce.learning_enrolments (source_row_id);
create index if not exists data_quality_findings_raw_row_id_idx on betty_workforce.data_quality_findings (raw_row_id);
create index if not exists m1_oaob_campus_yield_source_row_id_idx on betty_workforce.m1_oaob_campus_yield (source_row_id);
create index if not exists overall_demands_source_row_id_idx on betty_workforce.overall_demands (source_row_id);
create index if not exists insight_provenance_links_raw_row_id_idx on betty_workforce.insight_provenance_links (raw_row_id);
create index if not exists m1_oaob_market_competitive_offer_source_row_id_idx on betty_workforce.m1_oaob_market_competitive_offer (source_row_id);
create index if not exists m1_oaob_cost_per_hire_source_row_id_idx on betty_workforce.m1_oaob_cost_per_hire (source_row_id);
create index if not exists demand_roles_source_row_id_idx on betty_workforce.demand_roles (source_row_id);
create index if not exists mu_demands_source_row_id_idx on betty_workforce.mu_demands (source_row_id);
create index if not exists proactive_demands_source_row_id_idx on betty_workforce.proactive_demands (source_row_id);
create index if not exists m1_attrition_retention_fact_source_row_id_idx on betty_workforce.m1_attrition_retention_fact (source_row_id);
create index if not exists m1_oaob_hiring_fact_source_row_id_idx on betty_workforce.m1_oaob_hiring_fact (source_row_id);
create index if not exists contingent_assignments_source_row_id_idx on betty_workforce.contingent_assignments (source_row_id);
