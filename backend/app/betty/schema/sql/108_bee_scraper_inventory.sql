alter table betty_ingestion.bee_api_record
  drop constraint if exists bee_api_record_dataset_check;

alter table betty_ingestion.bee_api_record
  add constraint bee_api_record_dataset_check check (dataset in (
    'source_sites', 'sources', 'runs', 'payloads', 'raw_records', 'signals',
    'job_postings', 'job_role_snapshots', 'provenance', 'validation_events',
    'emissions', 'scraper_job_posts', 'scraper_job_postings_history'
  ));

alter table betty_ingestion.bee_api_record
  drop constraint if exists bee_api_record_market_check;

alter table betty_ingestion.bee_api_record
  add constraint bee_api_record_market_check check (market in ('SG', 'TH', 'ID', 'MY', 'GLOBAL'));
