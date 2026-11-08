-- 069: data-intake validation (#360, #361, #363).
--
-- 1. source_files.superseded_at / superseded_by: an intake activation that
--    fully replaces an earlier intake file's facts marks that file superseded.
-- 2. data_request_uploads.uploader_country_scopes: the uploader's country
--    scopes at upload time (null = every country), so the intake job can
--    reject rows outside them.
-- 3. data_intake_jobs.activation_override: the recorded reason an admin gave
--    for activating a job whose reject rate is above the gate.
-- 4. Natural-key unique indexes on the intake fact tables. Each is created
--    only when the existing rows already satisfy it; otherwise the migration
--    raises a NOTICE and skips it, so a deploy never fails on legacy
--    duplicates. Intake activation enforces the same keys in code.

alter table if exists betty_workforce.source_files
  add column if not exists superseded_at timestamptz,
  add column if not exists superseded_by uuid
    references betty_workforce.source_files(source_file_id);

alter table if exists betty_workforce.data_request_uploads
  add column if not exists uploader_country_scopes text[];

alter table if exists betty_workforce.data_intake_jobs
  add column if not exists activation_override jsonb;

do $$
begin
  if exists (
    select 1
      from betty_workforce.m1_attrition_retention_fact
     group by country, sup_org_l2, reinvention_partner, management_level_group, as_of_date
    having count(*) > 1
  ) then
    raise notice 'm1_attrition_retention_fact has duplicate natural keys; skipping m1_attrition_retention_fact_natural_key';
  else
    create unique index if not exists m1_attrition_retention_fact_natural_key
      on betty_workforce.m1_attrition_retention_fact
        (country, sup_org_l2, reinvention_partner, management_level_group, as_of_date)
      nulls not distinct;
  end if;

  if exists (
    select 1
      from betty_workforce.atp_hc_fact
     group by source_file_id, country, org_unit_3, management_level, metric_name
    having count(*) > 1
  ) then
    raise notice 'atp_hc_fact has duplicate natural keys within a source file; skipping atp_hc_fact_source_natural_key';
  else
    create unique index if not exists atp_hc_fact_source_natural_key
      on betty_workforce.atp_hc_fact
        (source_file_id, country, org_unit_3, management_level, metric_name)
      nulls not distinct;
  end if;

  if exists (
    select 1
      from betty_workforce.people_key_crosswalk
     group by enterprise_id
    having count(*) > 1
  ) then
    raise notice 'people_key_crosswalk has an enterprise_id in more than one source file; skipping people_key_crosswalk_enterprise_id_key';
  else
    create unique index if not exists people_key_crosswalk_enterprise_id_key
      on betty_workforce.people_key_crosswalk (enterprise_id);
  end if;
end $$;
