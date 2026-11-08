-- 067: Close the three raw-source gaps found in the 2026-09-29 audit of
-- raw_workbook_rows.
--
-- 1. FY26 Learning Insights "Priority Category" sheet (15,489 rows) was never
--    normalised. It holds four side-by-side lookup tables (FY26, FY23 and FY22
--    course catalogues, plus the GM SEA training plan list), each mapping a
--    course to its priority category. They go into course_priority_categories.
-- 2. 5,351 "SEA Learning Resources (1).xlsx" rows sat as 'error'
--    (missing_course_title). They are employees with no learning activity: no
--    course, registration, completion or hours. They are raw-only evidence, not
--    load failures, so they become 'skipped' (no_learning_activity).
-- 3. 1,007 Specialisations rows in the "Copy of SEA Skills..." workbook were
--    left 'pending', but every one is already loaded into person_specialisations
--    from the _v1 copy of the same report. Only the status was stale.

create table if not exists betty_workforce.course_priority_categories (
  course_priority_category_id uuid primary key default gen_random_uuid(),
  catalogue text not null check (catalogue in ('FY26', 'FY23', 'FY22', 'GM SEA training plan')),
  course_code text,
  course_title text not null,
  course_type text,
  priority_category text not null,
  -- Rows in the sheet that carried this exact mapping.
  source_row_count integer not null default 1,
  source_file_id uuid references betty_workforce.source_files(source_file_id) on delete cascade,
  source_row_id uuid references betty_workforce.raw_workbook_rows(raw_row_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The FY26 catalogue lists some courses under several types or priorities, so
-- every distinct combination is kept rather than picking one.
create unique index if not exists course_priority_categories_natural_key_uidx
  on betty_workforce.course_priority_categories (
    catalogue,
    coalesce(course_code, ''),
    lower(course_title),
    coalesce(course_type, ''),
    priority_category
  );

create index if not exists course_priority_categories_code_idx
  on betty_workforce.course_priority_categories (course_code)
  where course_code is not null;

-- Re-runnable: the raw loader resets rows to 'pending' on reload, so call this
-- again afterwards. Returns the number of mappings upserted.
create or replace function betty_workforce.normalize_course_priority_categories(p_source_file_id uuid)
returns int language plpgsql as $$
declare
  n int;
  zero_width constant text := '[' || U&'\200B\FEFF' || ']';
begin
  with r as (
    select raw_row_id, row_number, source_file_id, source_row_payload p
      from betty_workforce.raw_workbook_rows
     where source_file_id = p_source_file_id
       and worksheet_name = 'Priority Category'
  ), u as (
    select 'FY26' catalogue, p->>'Course Code' code, p->>'Course Name' title,
           p->>'Course Type' ctype, p->>'Priority Category' pc, raw_row_id, row_number, source_file_id from r
    union all
    select 'FY23', p->>'FY23Course Code', p->>'FY23Course Name',
           p->>'FY23Course Type', p->>'FY23Priority Category', raw_row_id, row_number, source_file_id from r
    union all
    select 'FY22', p->>'FY22Course Code', p->>'FY22Course Name',
           p->>'FY22Course Type', p->>'FY22Priority Category', raw_row_id, row_number, source_file_id from r
    union all
    select 'GM SEA training plan', null, p->>'GM SEA TRAINING PLAN COURSES',
           null, p->>'PRIORITY CATEGORIES', raw_row_id, row_number, source_file_id from r
  ), c as (
    select catalogue,
           nullif(nullif(btrim(regexp_replace(code, zero_width, '', 'g')), ''), '-') code,
           btrim(regexp_replace(title, zero_width, '', 'g')) title,
           nullif(btrim(ctype), '') ctype,
           btrim(pc) pc,
           raw_row_id, row_number, source_file_id
      from u
  ), k as (
    select c.*,
           count(*) over (partition by catalogue, coalesce(code, ''), lower(title), coalesce(ctype, ''), pc) n_rows,
           row_number() over (partition by catalogue, coalesce(code, ''), lower(title), coalesce(ctype, ''), pc
                              order by row_number) rn
      from c
     where coalesce(title, '') <> '' and coalesce(pc, '') <> ''
  )
  insert into betty_workforce.course_priority_categories
    (catalogue, course_code, course_title, course_type, priority_category,
     source_row_count, source_file_id, source_row_id)
  select catalogue, code, title, ctype, pc, n_rows, source_file_id, raw_row_id
    from k
   where rn = 1
  on conflict (catalogue, coalesce(course_code, ''), lower(course_title), coalesce(course_type, ''), priority_category)
  do update set
    source_row_count = excluded.source_row_count,
    source_file_id = excluded.source_file_id,
    source_row_id = excluded.source_row_id,
    updated_at = now();
  get diagnostics n = row_count;

  update betty_workforce.raw_workbook_rows
     set normalization_status = case
           when coalesce(source_row_payload->>'Course Name', source_row_payload->>'FY23Course Name',
                         source_row_payload->>'FY22Course Name', source_row_payload->>'GM SEA TRAINING PLAN COURSES') is null
           then 'skipped' else 'normalized' end,
         normalized_target = case
           when coalesce(source_row_payload->>'Course Name', source_row_payload->>'FY23Course Name',
                         source_row_payload->>'FY22Course Name', source_row_payload->>'GM SEA TRAINING PLAN COURSES') is null
           then 'raw_only' else 'course_priority_categories' end,
         normalization_errors = '[]'::jsonb
   where source_file_id = p_source_file_id
     and worksheet_name = 'Priority Category';

  return n;
end $$;

select betty_workforce.normalize_course_priority_categories(source_file_id)
  from betty_workforce.source_files
 where source_file_name = 'FY26 Learning Insights Data GM SEA.xlsx';

-- 2. Learning Resources rows with no course and no activity at all.
update betty_workforce.raw_workbook_rows r
   set normalization_status = 'skipped',
       normalized_target = 'raw_only',
       normalization_errors = '["no_learning_activity"]'::jsonb
  from betty_workforce.source_files sf
 where sf.source_file_id = r.source_file_id
   and sf.source_file_name = 'SEA Learning Resources (1).xlsx'
   and r.normalization_status = 'error'
   and r.normalization_errors ? 'missing_course_title'
   and coalesce(r.source_row_payload->>'Course Name', r.source_row_payload->>'Course Code',
                r.source_row_payload->>'Registration Date', r.source_row_payload->>'Completion Status',
                r.source_row_payload->>'Course Attendance Status', r.source_row_payload->>'Reference ID') is null
   and coalesce(r.source_row_payload->'Total Hours', '0'::jsonb) in ('0'::jsonb, 'null'::jsonb);

-- 3. Stale 'pending' Specialisations rows whose person + specialisation is
-- already loaded. people_key is 'sha256:' + sha256(lower(trim(Enterprise ID))),
-- matching scripts/build-normalized-bundle.py stable_key().
update betty_workforce.raw_workbook_rows r
   set normalization_status = 'normalized',
       normalized_target = 'person_specialisations',
       normalization_errors = '[]'::jsonb
  from betty_workforce.source_files sf
 where sf.source_file_id = r.source_file_id
   and sf.source_file_name = 'Copy of SEA Skills & Specialisations Report - 22 May 2026.xlsx'
   and r.worksheet_name = 'Specialisations'
   and r.normalization_status = 'pending'
   and exists (
     select 1
       from betty_workforce.people pe
       join betty_workforce.person_specialisations ps on ps.person_id = pe.person_id
       join betty_workforce.specialisations s on s.specialisation_id = ps.specialisation_id
      where pe.people_key = 'sha256:' || encode(sha256(convert_to(lower(btrim(r.source_row_payload->>'Enterprise ID')), 'UTF8')), 'hex')
        and lower(s.specialisation_name) = lower(btrim(r.source_row_payload->>'Specialization'))
   );

-- Refresh the Settings -> Data discrepancies log for the touched files.
do $$
begin
  if to_regprocedure('betty_workforce.run_data_discrepancy_checks(uuid)') is not null then
    perform betty_workforce.run_data_discrepancy_checks(source_file_id)
       from betty_workforce.source_files
      where source_file_name in (
        'FY26 Learning Insights Data GM SEA.xlsx',
        'SEA Learning Resources (1).xlsx',
        'Copy of SEA Skills & Specialisations Report - 22 May 2026.xlsx'
      );
  end if;
end $$;
