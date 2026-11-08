create index if not exists market_sources_source_identity_idx
  on betty_workforce.market_sources (
    lower(source_name),
    source_country,
    extraction_method,
    posting_snapshot_date
  );

create index if not exists job_postings_country_posted_date_idx
  on betty_workforce.job_postings (
    location_country,
    job_posted_date desc
  );

create index if not exists job_postings_market_recent_idx
  on betty_workforce.job_postings (
    job_posted_date desc,
    market_company_id,
    role_family
  );

create index if not exists job_postings_market_source_idx
  on betty_workforce.job_postings (
    market_source_id
  );

create index if not exists sector_classifications_job_posting_sector_idx
  on betty_workforce.sector_classifications (
    job_posting_id,
    priority_sector
  );

insert into betty_workforce.market_sources (
  source_name,
  source_type,
  source_url,
  source_country,
  source_region,
  extraction_date,
  posting_snapshot_date,
  extraction_method,
  source_confidence,
  duplicate_group_id,
  provenance_notes,
  source_payload
)
select
  source_name,
  source_type,
  null as source_url,
  source_country,
  source_region,
  max(extraction_date) as extraction_date,
  max(posting_snapshot_date) as posting_snapshot_date,
  extraction_method,
  avg(source_confidence) as source_confidence,
  null as duplicate_group_id,
  'Canonical source-level row consolidated from job-level collector rows.' as provenance_notes,
  jsonb_build_object(
    'consolidated_from_job_level_sources', count(*),
    'migration', '006_market_ingestion_guardrails'
  ) as source_payload
from betty_workforce.market_sources
where source_url is not null
group by source_name, source_type, source_country, source_region, extraction_method
on conflict (lower(source_name), coalesce(source_url, ''), extraction_method)
do update set
  posting_snapshot_date = greatest(
    betty_workforce.market_sources.posting_snapshot_date,
    excluded.posting_snapshot_date
  ),
  source_confidence = excluded.source_confidence,
  duplicate_group_id = null,
  provenance_notes = excluded.provenance_notes,
  source_payload = excluded.source_payload,
  updated_at = now();

update betty_workforce.job_postings jp
set market_source_id = canonical.market_source_id,
    updated_at = now()
from betty_workforce.market_sources original
join betty_workforce.market_sources canonical
  on lower(canonical.source_name) = lower(original.source_name)
 and canonical.source_url is null
 and canonical.extraction_method = original.extraction_method
where jp.market_source_id = original.market_source_id
  and original.source_url is not null;

delete from betty_workforce.market_sources ms
where ms.source_url is not null
  and not exists (
    select 1
    from betty_workforce.job_postings jp
    where jp.market_source_id = ms.market_source_id
  )
  and not exists (
    select 1
    from betty_workforce.sentiment_signals ss
    where ss.market_source_id = ms.market_source_id
  );
