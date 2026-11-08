-- #200: the FY27 ATP fact source on production was registered before the
-- loader wrote metadata.sourceIdentity (bc96e97cb), so fetchAtpData's
-- checksum + identity match finds no source and every country's M5 reads as
-- pending with zero rows. That in turn empties the country planning inputs
-- and blanks M6/M7 everywhere.
--
-- Stamp the approved identity onto that one source row. The match is pinned to
-- the approved workbook's SHA-256 (APPROVED_ATP_SOURCE in
-- lib/betty/ingestion/atp-loader.ts), so no other file can acquire the
-- identity. Idempotent: rows that already carry an identity are untouched.
-- Guarded on the table existing so a fresh database no-ops.
do $$
begin
  if to_regclass('betty_workforce.source_files') is null then
    raise notice '038: betty_workforce.source_files is absent, nothing to backfill';
    return;
  end if;

  update betty_workforce.source_files
     set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
           'sourceIdentity', 'notion:29e5c670f7e343329b120eccc6ccbd4e',
           'notionPageId', coalesce(metadata->>'notionPageId', '29e5c670f7e343329b120eccc6ccbd4e')
         )
   where source_family = 'atp_hc_fact'
     and lower(file_sha256) = '275ec1bb26fb46f7397ff71ad4d3d70e1fa3451ab776f316c5bcb07d665f5265'
     and coalesce(metadata->>'sourceIdentity', '') = '';
end
$$;
