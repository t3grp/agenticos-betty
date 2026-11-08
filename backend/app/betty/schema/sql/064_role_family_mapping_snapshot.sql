-- #339 Early.8: history for the mapped role family count.
--
-- canonical_role_family_comparison is a live view, so the count shown on M2
-- ("Mapped role families") has no past value to diff against. This table keeps
-- one row per day per scope; the dashboard compares today's live count with the
-- latest snapshot at least 7 days old.
--
-- country_code is each country present in the comparison view, or 'ALL' for
-- the combined scope fetchPyramidRows uses when no country is selected.
create table if not exists betty_workforce.role_family_mapping_snapshot (
  snapshot_date date not null,
  country_code text not null,
  mapped_role_family_count integer not null check (mapped_role_family_count >= 0),
  captured_at timestamptz not null default now(),
  primary key (snapshot_date, country_code)
);

-- Idempotent per day: re-running on the same date refreshes that day's row.
-- The mapped definition matches fetchPyramidRows exactly.
create or replace function betty_workforce.capture_role_family_mapping_snapshot()
returns integer
language sql
as $$
  with per_family as (
    select country_code, canonical_role_family_key, sum(internal_supply) as internal_supply
    from betty_workforce.canonical_role_family_comparison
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

select betty_workforce.capture_role_family_mapping_snapshot();
