# SG source scope blockers

SQL work stopped under step 3: these source schemas lack `country_code`.
No guessed country mapping or hardcoded SG label was added. Neither packed query
is implemented. The two manifest bindings and fixture renderers are ready for a
later SQL change after country scoping is resolved. PGlite tests for the two new
queries cannot run because those queries do not exist.

## Executive

`m1_attrition_retention_fact`: `id`, `country`, `sup_org_l2`, `reinvention_partner`, `management_level_group`, `headcount`, `voluntary_attrition_3m`, `involuntary_attrition_3m`, `kt_voluntary_attrition_3m`, `source_file_id`, `source_row_id`, `sheet_name`, `source_row_number`, `as_of_date`, `created_at`.

`m1_oaob_hiring_fact`: `id`, `country`, `requisition_number`, `career_track`, `management_level`, `management_level_group`, `job_profile`, `job_type`, `action_reason`, `candidate_id`, `gender`, `step`, `status`, `hire_type`, `application_date`, `offer_delivery_date`, `accepted_date`, `start_date`, `month`, `recruiting_requisition_flag`, `supervisory_org_level_1`, `skill`, `primary_skill`, `service_group_level_1`, `job_family`, `reinvention_partner`, `source_file_id`, `source_row_id`, `sheet_name`, `source_row_number`, `as_of_date`, `created_at`.

`m1_oaob_market_competitive_offer`: `id`, `management_level_group`, `hires`, `hires_at_market_competitive`, `offer_acceptance_rate`, `remarks`, `source_file_id`, `source_row_id`, `sheet_name`, `source_row_number`, `as_of_date`, `created_at`.

`insight_card_stream` (existing synthetic source contract in
`scripts/betty/test_batch2_contracts.py`): `country_scope`, `severity_score`,
`headline`, `evidence_summary`, `recommended_action`, `confidence_label`,
`validation_status`, `rbac_scope`, `why_paths`.

## Landscape

Existing PGlite source contracts in `scripts/betty/test_dashboard_metrics_by_sector.py`
and `scripts/betty/test_landscape_composition.py` list these joined sources without
`country_code`:

- `workforce_industry_clusters`: `person_id`, `leadership_cluster`.
- `person_skills`: `person_id`, `skill_id`.
- `skills`: `skill_id`.
- `learning_enrolments`: `person_id`.
- `market_sources`: `market_source_id`, `source_country`.
- `job_postings`: `job_posting_id`, `market_source_id`, `market_company_id`.
- `market_companies`: `market_company_id`, `company_sector_tag`.
- `sector_classifications`: `job_posting_id`, `priority_sector`.

These are repository fixture contracts, not live schema introspection.
The existing PG02 SQL scopes these through joins. Approval of that approach for
SG is needed under this task's stricter stop rule. No live database was accessed.
