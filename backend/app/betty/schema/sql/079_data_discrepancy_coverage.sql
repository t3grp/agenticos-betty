-- 079 Data discrepancy checks: rates, duplicate keys, ATP vs roster, staleness (#364).
-- Redefines run_data_discrepancy_checks() from migration 060 (the only earlier
-- definition) with more checks, run after every intake activation, ops loader
-- publish and production ingestion persist:
--   rate_out_of_range      critical  M1 attrition rate < 0 or > 5, campus yield
--                                    or offer acceptance outside 0-1
--   atp_rate_out_of_range  warning   ATP percent metric outside -1 to 1
--   duplicate_natural_key  warning   M1 attrition key repeated across live files,
--                                    ATP key repeated within a file
--   atp_vs_roster          warning   ATP FY26 Ending FTE > 20% off roster headcount
--   stale_snapshot         warning   newest file of a family older than its max age
-- Checks 1-5 are unchanged. Re-run scripts/ops/run-data-discrepancy-checks.sql
-- after deploy to backfill already-loaded files (not run here: too slow for
-- startup, see 060).

create or replace function betty_workforce.run_data_discrepancy_checks(p_source_file_id uuid)
returns int language plpgsql as $$
declare
  sf record;
  prev record;
  found_keys text[] := '{}';
  n int;
  v_total int;
  v_prev_total int;
  v_leavers int;
  v_joiners int;
  v_cols text[];
  v_distinct int;
  v_value text;
  n2 int;
  n3 int;
  v_max numeric;
  v_atp uuid;
  v_details jsonb;
  v_max_age int;
  v_as_of date;
begin
  select * into sf from betty_workforce.source_files where source_file_id = p_source_file_id;
  if not found then
    return 0;
  end if;

  -- 1. Raw rows that failed normalisation. Rows marked 'skipped' are kept as
  -- raw-only evidence on purpose, so only errors count.
  select count(*) into n
    from betty_workforce.raw_workbook_rows
   where source_file_id = sf.source_file_id and normalization_status = 'error';
  if n > 0 then
    select e into v_value from (
      select jsonb_array_elements_text(normalization_errors) e
        from betty_workforce.raw_workbook_rows
       where source_file_id = sf.source_file_id and normalization_status = 'error'
         and jsonb_typeof(normalization_errors) = 'array') r
     group by e order by count(*) desc limit 1;
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'rows_not_loaded', 'critical',
      'Rows failed to load',
      format('%s rows in %s failed normalisation%s.', n, sf.source_file_name,
        coalesce(format(' (most common reason: %s)', v_value), '')),
      n, jsonb_build_object('errors', n, 'top_reason', v_value));
    found_keys := array_append(found_keys, 'rows_not_loaded');
  end if;

  -- 2. People with no Supervisory Organization Level 2 (breaks org scoping).
  if sf.source_family in ('employee_headcount','contingent_workforce') then
    select count(*),
           count(*) filter (where nullif(btrim(source_row_payload->>'Supervisory Organization Level 2'), '') is null)
      into v_total, n
      from betty_workforce.people where source_file_id = sf.source_file_id;
    if n > 0 then
      perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'missing_supervisory_org', 'warning',
        'Missing supervisory organisation',
        format('%s of %s people have no Supervisory Organization Level 2, so they cannot be scoped to an org (e.g. Anoop Sagoo).', n, v_total),
        n, jsonb_build_object('missing', n, 'people', v_total));
      found_keys := array_append(found_keys, 'missing_supervisory_org');
    end if;
  end if;

  -- 3 + 4. Compare against the previous headcount snapshot. Contingent files
  -- come from different systems (Workday vs contractor lists), so they are
  -- not compared with each other.
  if sf.source_family = 'employee_headcount' and sf.snapshot_date is not null then
    select * into prev from betty_workforce.source_files
     where source_family = sf.source_family
       and snapshot_date < sf.snapshot_date
       and source_file_id <> sf.source_file_id
     order by snapshot_date desc limit 1;

    if found then
      select count(*) into v_prev_total from betty_workforce.raw_workbook_rows where source_file_id = prev.source_file_id;
      if v_prev_total = 0 then
        v_prev_total := coalesce(prev.raw_row_count, 0);
      end if;
      select count(*) into v_total from betty_workforce.people where source_file_id = sf.source_file_id;
      -- The loader re-points people present in both snapshots at the newer
      -- file, so rows still on the previous file are people who left.
      select count(*) into v_leavers from betty_workforce.people where source_file_id = prev.source_file_id;
      v_joiners := greatest(v_total - (v_prev_total - v_leavers), 0);

      if v_prev_total > 0 and v_total > 0 then
        perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'roster_change', 'info',
          'Headcount change vs previous snapshot',
          format('%s (%s) had %s people; %s (%s) has %s. %s in both, %s only in the earlier file (likely leavers), about %s new. Net %s.',
            prev.source_file_name, prev.snapshot_date, v_prev_total,
            sf.source_file_name, sf.snapshot_date, v_total,
            v_prev_total - v_leavers, v_leavers, v_joiners, v_total - v_prev_total),
          v_leavers + v_joiners,
          jsonb_build_object(
            'previous_source_file_id', prev.source_file_id,
            'previous_snapshot', prev.snapshot_date,
            'previous_total', v_prev_total,
            'current_total', v_total,
            'in_both', v_prev_total - v_leavers,
            'previous_only', v_leavers,
            'new', v_joiners,
            'net', v_total - v_prev_total,
            'by_country', (
              select coalesce(jsonb_object_agg(c, jsonb_build_object('previous', pc, 'current', cc)), '{}'::jsonb)
                from (
                  select coalesce(a.c, b.c) c, coalesce(a.n, 0) pc, coalesce(b.n, 0) cc
                    from (select source_row_payload->>'Country Territory Code' c, count(*) n
                            from betty_workforce.raw_workbook_rows where source_file_id = prev.source_file_id group by 1) a
                    full join (select country_code c, count(*) n
                            from betty_workforce.people where source_file_id = sf.source_file_id group by 1) b on a.c = b.c
                   where coalesce(a.c, b.c) is not null
                ) x)));
        found_keys := array_append(found_keys, 'roster_change');
      end if;

      select array_agg(k order by k) into v_cols from (
        select distinct jsonb_object_keys(source_row_payload) k
          from betty_workforce.raw_workbook_rows where source_file_id = prev.source_file_id
        except
        select distinct jsonb_object_keys(source_row_payload)
          from betty_workforce.raw_workbook_rows where source_file_id = sf.source_file_id
      ) d;
      if coalesce(array_length(v_cols, 1), 0) > 0 and exists (
        select 1 from betty_workforce.raw_workbook_rows where source_file_id = sf.source_file_id
      ) then
        perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'dropped_columns', 'warning',
          'Columns missing vs previous snapshot',
          format('%s columns in %s are not in this file: %s.', array_length(v_cols, 1), prev.source_file_name, array_to_string(v_cols, ', ')),
          array_length(v_cols, 1), jsonb_build_object('columns', to_jsonb(v_cols), 'previous_source_file_id', prev.source_file_id));
        found_keys := array_append(found_keys, 'dropped_columns');
      end if;
    end if;
  end if;

  -- 5. M1 org columns that are blank or a single value (org filter would do nothing).
  select count(*), count(distinct nullif(btrim(sup_org_l2), '')), min(nullif(btrim(sup_org_l2), ''))
    into n, v_distinct, v_value
    from betty_workforce.m1_attrition_retention_fact where source_file_id = sf.source_file_id;
  if n > 0 and v_distinct <= 1 then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'm1_attrition_org_unusable', 'warning',
      'Attrition org column cannot scope',
      case when v_distinct = 0 then format('Sup Org L2 is blank on all %s attrition rows.', n)
           else format('Sup Org L2 is "%s" on all %s attrition rows, so it cannot tell orgs apart.', v_value, n) end,
      n, jsonb_build_object('rows', n, 'distinct_values', v_distinct, 'value', v_value));
    found_keys := array_append(found_keys, 'm1_attrition_org_unusable');
  end if;

  select count(*), count(distinct nullif(btrim(supervisory_org_level_1), '')), min(nullif(btrim(supervisory_org_level_1), ''))
    into n, v_distinct, v_value
    from betty_workforce.m1_oaob_hiring_fact where source_file_id = sf.source_file_id;
  if n > 0 and v_distinct <= 1 then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'm1_hiring_org_unusable', 'warning',
      'Hiring org column cannot scope',
      case when v_distinct = 0 then format('Supervisory Org Level 1 is blank on all %s hiring rows.', n)
           else format('Supervisory Org Level 1 is "%s" on all %s hiring rows, so it cannot tell orgs apart.', v_value, n) end,
      n, jsonb_build_object('rows', n, 'distinct_values', v_distinct, 'value', v_value));
    found_keys := array_append(found_keys, 'm1_hiring_org_unusable');
  end if;

  -- 6. Rates outside their valid range (critical). M1 3-month attrition uses
  -- the intake contract's bounds (src/applications/data-intake/contracts/
  -- m1-attrition.ts): small denominators legitimately push a 3-month rate
  -- above 1, so only < 0 or > 5 is flagged. That still catches a percent
  -- typed as a whole number (13.46 instead of 0.1346). Campus yield and offer
  -- acceptance are shares of a whole, so anything outside 0-1 is wrong.
  select count(*),
         max(greatest(voluntary_attrition_3m, involuntary_attrition_3m, kt_voluntary_attrition_3m))
    into n, v_max
    from betty_workforce.m1_attrition_retention_fact
   where source_file_id = sf.source_file_id
     and (voluntary_attrition_3m < 0 or voluntary_attrition_3m > 5
       or involuntary_attrition_3m < 0 or involuntary_attrition_3m > 5
       or kt_voluntary_attrition_3m < 0 or kt_voluntary_attrition_3m > 5);
  select count(*) into n2
    from betty_workforce.m1_oaob_campus_yield
   where source_file_id = sf.source_file_id and (yield_rate < 0 or yield_rate > 1);
  select count(*) into n3
    from betty_workforce.m1_oaob_market_competitive_offer
   where source_file_id = sf.source_file_id and (offer_acceptance_rate < 0 or offer_acceptance_rate > 1);
  if n + n2 + n3 > 0 then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'rate_out_of_range', 'critical',
      'Rates outside the valid range',
      concat_ws(' ',
        case when n > 0 then format('%s attrition rows have a 3-month rate below 0 or above 5 (highest %s); rates are fractions, so 13.46%% is 0.1346.', n, v_max) end,
        case when n2 > 0 then format('%s campus yield rows are outside 0-1.', n2) end,
        case when n3 > 0 then format('%s offer acceptance rows are outside 0-1.', n3) end),
      n + n2 + n3,
      jsonb_build_object('attrition_rows', n, 'attrition_max', v_max,
        'campus_yield_rows', n2, 'offer_acceptance_rows', n3));
    found_keys := array_append(found_keys, 'rate_out_of_range');
  end if;

  -- ATP percent metrics are fractions (M5 intake contract), but older ATP
  -- uploads carry no unit, so a whole-number percent here is a warning only.
  select count(*), max(greatest(abs(fy25), abs(fy26), abs(fy27)))
    into n, v_max
    from betty_workforce.atp_hc_fact
   where source_file_id = sf.source_file_id
     and metric_name like '%\%%'
     and (abs(fy25) > 1 or abs(fy26) > 1 or abs(fy27) > 1);
  if n > 0 then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'atp_rate_out_of_range', 'warning',
      'ATP percentages look like whole numbers',
      format('%s ATP percent-metric rows have a value outside -1 to 1 (largest %s). ATP percentages should be fractions (0.12 = 12%%).', n, v_max),
      n, jsonb_build_object('rows', n, 'largest', v_max));
    found_keys := array_append(found_keys, 'atp_rate_out_of_range');
  end if;

  -- 7. Duplicate natural keys (warning). M1 attrition keys are checked
  -- across every live (not superseded) file, since a key loaded twice is
  -- double counted; ATP keys are per source file. Same keys as migration
  -- 069's unique indexes and the intake contracts.
  with mine as (
    select distinct coalesce(country, '') c, coalesce(sup_org_l2, '') o,
           coalesce(reinvention_partner, '') rp, coalesce(management_level_group, '') mlg,
           coalesce(as_of_date, date '1900-01-01') d
      from betty_workforce.m1_attrition_retention_fact
     where source_file_id = sf.source_file_id
  ), dup as (
    select count(*) c, count(distinct f.source_file_id) files
      from mine m
      join betty_workforce.m1_attrition_retention_fact f
        on coalesce(f.country, '') = m.c
       and coalesce(f.sup_org_l2, '') = m.o
       and coalesce(f.reinvention_partner, '') = m.rp
       and coalesce(f.management_level_group, '') = m.mlg
       and coalesce(f.as_of_date, date '1900-01-01') = m.d
      join betty_workforce.source_files s
        on s.source_file_id = f.source_file_id and s.superseded_at is null
     group by m.c, m.o, m.rp, m.mlg, m.d
    having count(*) > 1
  )
  select count(*), coalesce(sum(c), 0), count(*) filter (where files > 1)
    into n, v_total, n2
    from dup;
  select count(*), coalesce(sum(c), 0) into n3, v_prev_total from (
    select count(*) c
      from betty_workforce.atp_hc_fact
     where source_file_id = sf.source_file_id
     group by country, org_unit_3, management_level, metric_name
    having count(*) > 1
  ) d;
  if n + n3 > 0 then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'duplicate_natural_key', 'warning',
      'Duplicate rows for the same key',
      concat_ws(' ',
        case when n > 0 then format('%s attrition keys (country, Sup Org L2, partner, level group, as-of date) appear more than once across %s rows%s.',
          n, v_total, case when n2 > 0 then format(', %s of them in another live file', n2) else '' end) end,
        case when n3 > 0 then format('%s ATP keys (country, org unit, level, metric) appear more than once across %s rows.', n3, v_prev_total) end),
      v_total + v_prev_total,
      jsonb_build_object('attrition_keys', n, 'attrition_rows', v_total, 'attrition_keys_in_other_files', n2,
        'atp_keys', n3, 'atp_rows', v_prev_total));
    found_keys := array_append(found_keys, 'duplicate_natural_key');
  end if;

  -- 8. ATP Ending FTE vs roster headcount (warning). Compares the ATP total
  -- FY26 Ending FTE with current employee headcount (people_current, the
  -- dashboard's roster) per country. FTE and headcount differ by part-timers
  -- and timing, so only a gap above 20% is flagged, and countries with no
  -- roster rows are skipped (missing data, not a mismatch).
  if sf.source_family in ('atp_hc_fact', 'employee_headcount') then
    v_atp := null;
    if sf.source_family = 'atp_hc_fact' then
      v_atp := sf.source_file_id;
    else
      select s.source_file_id into v_atp
        from betty_workforce.source_files s
       where s.source_family = 'atp_hc_fact'
         and s.superseded_at is null
         and exists (select 1 from betty_workforce.atp_hc_fact a where a.source_file_id = s.source_file_id)
       order by s.ingested_at desc
       limit 1;
    end if;

    if v_atp is not null then
      select count(*) filter (where abs(x.hc - x.fte) > 0.2 * x.fte),
             coalesce(jsonb_object_agg(x.cc, jsonb_build_object('atp_ending_fte_fy26', x.fte, 'roster_headcount', x.hc)), '{}'::jsonb),
             string_agg(format('%s ATP %s vs roster %s', x.cc, round(x.fte), x.hc), '; ' order by x.cc)
               filter (where abs(x.hc - x.fte) > 0.2 * x.fte)
        into n, v_details, v_value
        from (
          select a.cc, a.fte, r.hc
            from (
              select case btrim(country)
                       when 'Singapore' then 'SG' when 'Thailand' then 'TH'
                       when 'Indonesia' then 'ID' when 'Malaysia' then 'MY'
                       else btrim(country) end cc,
                     (array_agg(fy26 order by id desc))[1] fte
                from betty_workforce.atp_hc_fact
               where source_file_id = v_atp
                 and metric_name = 'Ending FTE'
                 and org_unit_3 = 'Total'
                 and management_level is null
                 and fy26 is not null
               group by 1
            ) a
            join (
              select country_code::text cc, count(*) hc
                from betty_workforce.people_current
               where worker_type = 'employee' and country_code is not null
               group by 1
            ) r on r.cc = a.cc
           where a.fte > 0
        ) x;
      if n > 0 then
        perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'atp_vs_roster', 'warning',
          'ATP Ending FTE does not match roster headcount',
          format('ATP FY26 Ending FTE is more than 20%% away from current roster headcount in %s country(ies): %s.', n, v_value),
          n, jsonb_build_object('atp_source_file_id', v_atp, 'by_country', v_details));
        found_keys := array_append(found_keys, 'atp_vs_roster');
      end if;
    end if;
  end if;

  -- 9. Stale snapshot (warning): this file is the newest of its family and
  -- its as-of date is older than the family's maximum age. Ages follow the
  -- proposed planning freshness policy (lib/betty/planning/baseline-policy.ts:
  -- workforce 45 days, ATP 400, DDSS 14); M1 attrition is a 3-month rate, so
  -- it gets one quarter plus a month (120 days).
  v_max_age := case sf.source_family
    when 'employee_headcount' then 45
    when 'contingent_workforce' then 45
    when 'atp_hc_fact' then 400
    when 'ddss_demand' then 14
    when 'm1_oaob_attrition' then 120
  end;
  v_as_of := sf.snapshot_date;
  if v_as_of is null and sf.source_family = 'm1_oaob_attrition' then
    select max(as_of_date) into v_as_of
      from betty_workforce.m1_attrition_retention_fact where source_file_id = sf.source_file_id;
  end if;
  if v_max_age is not null and v_as_of is not null
     and v_as_of < current_date - v_max_age
     and sf.superseded_at is null
     and not exists (
       select 1 from betty_workforce.source_files o
        where o.source_family = sf.source_family
          and o.source_file_id <> sf.source_file_id
          and o.superseded_at is null
          and o.snapshot_date > v_as_of)
     and not (sf.source_family = 'm1_oaob_attrition' and exists (
       select 1 from betty_workforce.m1_attrition_retention_fact f
        where f.source_file_id <> sf.source_file_id and f.as_of_date > v_as_of)) then
    perform betty_workforce.record_data_discrepancy(sf.source_file_id, 'stale_snapshot', 'warning',
      'Data is out of date',
      format('%s is the newest %s file, but its data is as of %s (%s days old; limit %s days).',
        sf.source_file_name, sf.source_family, v_as_of, current_date - v_as_of, v_max_age),
      0, jsonb_build_object('as_of', v_as_of, 'age_days', current_date - v_as_of, 'max_age_days', v_max_age));
    found_keys := array_append(found_keys, 'stale_snapshot');
  end if;

  -- Findings that no longer reproduce and were never reviewed are cleared.
  delete from betty_workforce.data_discrepancies
   where source_file_id = sf.source_file_id
     and status = 'open'
     and not (check_key = any (found_keys));

  return coalesce(array_length(found_keys, 1), 0);
end;
$$;
