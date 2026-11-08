alter table betty_ingestion.bee_api_sync
  add column if not exists export_id uuid,
  add column if not exists exported_at timestamptz,
  add column if not exists permission_revision text,
  add column if not exists export_manifest jsonb;
