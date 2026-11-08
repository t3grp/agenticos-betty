alter table if exists betty_workforce.raw_workbook_rows
  drop constraint if exists raw_workbook_rows_source_file_id_row_hash_key;

create index if not exists raw_workbook_rows_source_file_row_hash_idx
  on betty_workforce.raw_workbook_rows (source_file_id, row_hash);
