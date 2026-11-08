-- Unique keys on the five dashboard rollups that had none, and indexes on the
-- foreign keys that point at the largest tables.
--
-- Rollups: the refresh functions delete and re-insert, so two refreshes that
-- overlap leave every row twice and nothing rejects it. Each key below is one
-- the refresh already produces uniquely (a row_number() rank per scope, or the
-- GROUP BY columns), so a normal refresh is unaffected and an overlapping one
-- now fails with a unique violation instead of silently doubling the rows.
-- Rollup rows are derived, so any duplicates already present are removed
-- (newest refreshed_at kept) before the index is built.
--
-- Foreign keys: Postgres does not index the referencing column, so every
-- delete or key change on the parent scans the child. IF NOT EXISTS, because
-- prod may have been indexed by hand with CREATE INDEX CONCURRENTLY (see 052).

-- 1. dashboard_industry_cluster_rollup: (scope, rank_order). Replaces the
--    non-unique index 008 created on the same columns.
delete from betty_workforce.dashboard_industry_cluster_rollup
where ctid in (
  select ctid from (
    select ctid,
           row_number() over (
             partition by coalesce(country_code, '__all__'), rank_order
             order by refreshed_at desc
           ) as rn
    from betty_workforce.dashboard_industry_cluster_rollup
  ) d
  where d.rn > 1
);
drop index if exists betty_workforce.dashboard_industry_cluster_rollup_scope_rank_idx;
create unique index if not exists dashboard_industry_cluster_rollup_scope_rank_uidx
  on betty_workforce.dashboard_industry_cluster_rollup (coalesce(country_code, '__all__'), rank_order);

-- 2. dashboard_skills_readiness_rollup: (scope, sort_order).
delete from betty_workforce.dashboard_skills_readiness_rollup
where ctid in (
  select ctid from (
    select ctid,
           row_number() over (
             partition by coalesce(country_code, '__all__'), sort_order
             order by refreshed_at desc
           ) as rn
    from betty_workforce.dashboard_skills_readiness_rollup
  ) d
  where d.rn > 1
);
drop index if exists betty_workforce.dashboard_skills_readiness_rollup_scope_order_idx;
create unique index if not exists dashboard_skills_readiness_rollup_scope_order_uidx
  on betty_workforce.dashboard_skills_readiness_rollup (coalesce(country_code, '__all__'), sort_order);

-- 3. dashboard_learning_capability_rollup: (scope, rank_order).
delete from betty_workforce.dashboard_learning_capability_rollup
where ctid in (
  select ctid from (
    select ctid,
           row_number() over (
             partition by coalesce(country_code, '__all__'), rank_order
             order by refreshed_at desc
           ) as rn
    from betty_workforce.dashboard_learning_capability_rollup
  ) d
  where d.rn > 1
);
drop index if exists betty_workforce.dashboard_learning_capability_rollup_scope_rank_idx;
create unique index if not exists dashboard_learning_capability_rollup_scope_rank_uidx
  on betty_workforce.dashboard_learning_capability_rollup (coalesce(country_code, '__all__'), rank_order);

-- 4. dashboard_market_sector_job_trends: one row per scope, sector, title and
--    day (the refresh groups by exactly these). The lookup index stays.
delete from betty_workforce.dashboard_market_sector_job_trends
where ctid in (
  select ctid from (
    select ctid,
           row_number() over (
             partition by coalesce(source_country::text, '__all__'), sector, job_title, posted_date
             order by refreshed_at desc
           ) as rn
    from betty_workforce.dashboard_market_sector_job_trends
  ) d
  where d.rn > 1
);
create unique index if not exists dashboard_market_sector_job_trends_key_uidx
  on betty_workforce.dashboard_market_sector_job_trends (
    coalesce(source_country::text, '__all__'),
    sector,
    job_title,
    posted_date
  );

-- 5. dashboard_role_family_comparison_rollup: one row per country and role
--    family (081 had no index at all; the table is small).
delete from betty_workforce.dashboard_role_family_comparison_rollup
where ctid in (
  select ctid from (
    select ctid,
           row_number() over (
             partition by coalesce(country_code::text, '__all__'), canonical_role_family_key
             order by refreshed_at desc
           ) as rn
    from betty_workforce.dashboard_role_family_comparison_rollup
  ) d
  where d.rn > 1
);
create unique index if not exists dashboard_role_family_comparison_rollup_key_uidx
  on betty_workforce.dashboard_role_family_comparison_rollup (
    coalesce(country_code::text, '__all__'),
    canonical_role_family_key
  );

-- 6. Foreign keys without a covering index, largest referencing tables first
--    (row counts from the June prod copy in the schema review).
create index if not exists person_skills_skill_id_idx
  on betty_workforce.person_skills (skill_id);
create index if not exists learning_enrolments_course_id_idx
  on betty_workforce.learning_enrolments (course_id);
create index if not exists sector_classifications_market_company_id_idx
  on betty_workforce.sector_classifications (market_company_id);
create index if not exists skill_evidence_signals_skill_id_idx
  on betty_workforce.skill_evidence_signals (skill_id);
create index if not exists proficiency_validations_skill_id_idx
  on betty_workforce.proficiency_validations (skill_id);
create index if not exists sentiment_signals_market_company_id_idx
  on betty_workforce.sentiment_signals (market_company_id);
create index if not exists sentiment_signals_market_source_id_idx
  on betty_workforce.sentiment_signals (market_source_id);
create index if not exists market_trends_skill_id_idx
  on betty_workforce.market_trends (skill_id);
