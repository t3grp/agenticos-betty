-- 070 (#400): Malaysia is out of scope again (decision 2026-09-29): SG/TH/ID only.
-- Supersedes 065 and 068, which added MY back to the data_requests lists.
-- Removes MY from every request's country list (mirrors 063) and restores the
-- TH/ID-only wording on m4-employee-reviews and c8-strategy-on-a-page-th-id.
-- No rows are deleted.
update betty_workforce.data_requests
   set countries = array_remove(countries, 'MY'), updated_at = now()
 where 'MY' = any(countries);

update betty_workforce.data_requests
   set title = 'Employee reviews (TH, ID)',
       description = 'Employee review exports for Thailand and Indonesia.',
       updated_at = now()
 where slug = 'm4-employee-reviews';

update betty_workforce.data_requests
   set title = 'FY27 strategy on a page (TH, ID)',
       description = 'FY27 strategy on a page for Thailand and Indonesia (SG is already loaded), used for M1 key sectors and M7 country ambitions.',
       updated_at = now()
 where slug = 'c8-strategy-on-a-page-th-id';

-- Keep the daily mapped role family snapshot in step with fetchPyramidRows,
-- which excludes MY again (SG/TH/ID only). Existing snapshot rows are kept.
create or replace function betty_workforce.capture_role_family_mapping_snapshot()
returns integer
language sql
as $$
  with per_family as (
    select country_code, canonical_role_family_key, sum(internal_supply) as internal_supply
    from betty_workforce.canonical_role_family_comparison
    where country_code in ('SG', 'TH', 'ID')
    group by 1, 2
  ),
  all_family as (
    select canonical_role_family_key, sum(internal_supply) as internal_supply
    from per_family
    group by 1
  ),
  counts as (
    select country_code,
           count(*) filter (where canonical_role_family_key <> 'OTHER_UNCLASSIFIED' and internal_supply > 0)::int as mapped
    from per_family
    group by 1
    union all
    select 'ALL',
           count(*) filter (where canonical_role_family_key <> 'OTHER_UNCLASSIFIED' and internal_supply > 0)::int
    from all_family
    having count(*) > 0
  ),
  written as (
    insert into betty_workforce.role_family_mapping_snapshot
      (snapshot_date, country_code, mapped_role_family_count, captured_at)
    select current_date, country_code, mapped, now()
    from counts
    on conflict (snapshot_date, country_code) do update set
      mapped_role_family_count = excluded.mapped_role_family_count,
      captured_at = excluded.captured_at
    returning 1
  )
  select count(*)::int from written
$$;
