-- 060 Data discrepancies log.
-- One row per (source file, check). Written by run_data_discrepancy_checks()
-- after every intake activation and ops loader publish; listed to T3 admins in
-- Settings -> Data discrepancies. Re-running a check updates its numbers but
-- keeps the reviewer's status.

create table if not exists betty_workforce.data_discrepancies (
  id uuid primary key default gen_random_uuid(),
  source_file_id uuid not null references betty_workforce.source_files(source_file_id) on delete cascade,
  check_key text not null,
  severity text not null check (severity in ('info','warning','critical')),
  title text not null,
  detail text not null,
  affected_rows int not null default 0,
  metrics jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','acknowledged','resolved')),
  reviewed_by text,
  reviewed_at timestamptz,
  detected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_file_id, check_key)
);

create index if not exists data_discrepancies_detected_idx
  on betty_workforce.data_discrepancies (detected_at desc);

create or replace function betty_workforce.record_data_discrepancy(
  p_source_file_id uuid, p_check_key text, p_severity text, p_title text,
  p_detail text, p_affected_rows int, p_metrics jsonb
) returns void language sql as $$
  insert into betty_workforce.data_discrepancies
    (source_file_id, check_key, severity, title, detail, affected_rows, metrics)
  values (p_source_file_id, p_check_key, p_severity, p_title, p_detail, p_affected_rows, p_metrics)
  on conflict (source_file_id, check_key) do update set
    severity = excluded.severity,
    title = excluded.title,
    detail = excluded.detail,
    affected_rows = excluded.affected_rows,
    metrics = excluded.metrics,
    updated_at = now()
$$;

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

  -- Findings that no longer reproduce and were never reviewed are cleared.
  delete from betty_workforce.data_discrepancies
   where source_file_id = sf.source_file_id
     and status = 'open'
     and not (check_key = any (found_keys));

  return coalesce(array_length(found_keys, 1), 0);
end;
$$;

-- Backfill for already-loaded files is NOT run here (it takes ~100s on prod,
-- too long for startup). Run scripts/ops/run-data-discrepancy-checks.sql once
-- after deploy.
