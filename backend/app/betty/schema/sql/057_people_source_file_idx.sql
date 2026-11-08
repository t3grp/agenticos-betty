-- #183: people_current joins people on (country_code, source_file_id = any(selection)).
-- Without this index every planning baseline request seq-scanned all of people
-- (wide rows with source_row_payload) once per selected source file: ~500 ms for SG.

create index if not exists people_source_file_country_idx
  on betty_workforce.people (source_file_id, country_code);
