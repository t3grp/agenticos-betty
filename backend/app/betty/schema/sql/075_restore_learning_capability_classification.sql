-- 075 Restore the classified learning-capability rollup.
--
-- 009 built dashboard_learning_capability_rollup by running each course title
-- through classify_capability_text(). 027 (copied by 035 and 073) replaced
-- that insert with a plain group-by on courses.capability_category, a column
-- nothing ever writes: all 14,076 prod courses carry its 'Unclassified'
-- default (005). Since then M3 "Learning Coverage Mix" has shown a single
-- Unclassified bar for every country (282,005 enrolments, 2026-10-01), while
-- the classifier, still live in prod, maps ~40% of courses to a capability.
--
-- Fix: refresh_dashboard_learning_capability_rollup() repeats 009's
-- classification, keeping 073's population (enrolments joined to people,
-- employees only per country scope). Two changes from 009:
--   - a learner with no people row counts only in the all-countries scope,
--     not in every country (009/073 leaked them into SG/TH/MY/ID alike);
--   - courses are classified once, not once per enrolment per scope.
-- refresh_dashboard_analytics_rollups() calls it after _scoped_base(), whose
-- unclassified insert it replaces (same transaction, so readers never see the
-- intermediate rows). Any future migration that redefines
-- refresh_dashboard_analytics_rollups() must keep calling it.

create or replace function betty_workforce.refresh_dashboard_learning_capability_rollup()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_learning_capability_rollup;

  insert into betty_workforce.dashboard_learning_capability_rollup (
    country_code,
    capability_category,
    capability_confidence,
    capability_rationale,
    capability_review_status,
    enrolment_count,
    rank_order,
    refreshed_at,
    capability_key,
    classification_status,
    classification_rule_version,
    source_signal
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  course_classes as (
    select cr.course_id, c.*
    from betty_workforce.courses cr
    cross join lateral betty_workforce.classify_capability_text(coalesce(cr.course_title, '')) c
  ),
  classified as (
    select s.country_code,
           cc.capability_key,
           cc.display_name,
           cc.classification_status,
           cc.classification_confidence,
           cc.classification_rule_version,
           cc.classification_rationale,
           -- One example signal per group; the raw signal is per course.
           min(cc.source_signal) as source_signal,
           count(*)::int as enrolment_count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join course_classes cc using (course_id)
    left join betty_workforce.people p using (person_id)
    where (p.person_id is null and s.country_code is null)
       or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
    group by 1, 2, 3, 4, 5, 6, 7
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by case when classification_status = 'auto_classified' then 0 else 1 end,
                      enrolment_count desc,
                      display_name
           ) as rank_order
    from classified
  )
  select country_code,
         display_name,
         classification_confidence,
         classification_rationale,
         classification_status,
         enrolment_count,
         rank_order,
         refreshed_at_value,
         capability_key,
         classification_status,
         classification_rule_version,
         source_signal
  from ranked
  where rank_order <= 20;
end;
$$;

create or replace function betty_workforce.refresh_dashboard_analytics_rollups()
returns void
language plpgsql
as $$
begin
  perform betty_workforce.refresh_dashboard_analytics_rollups_scoped_base();
  perform betty_workforce.refresh_dashboard_skills_readiness_rollup();
  perform betty_workforce.refresh_dashboard_learning_capability_rollup();
  perform betty_workforce.refresh_dashboard_workforce_scope_rollup();
end;
$$;

select betty_workforce.refresh_dashboard_learning_capability_rollup();
