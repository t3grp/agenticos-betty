# bee.write_pointer

Records the run log and moves the active-revision pointer in `bee_sync_runs`. It runs last, after every
`bee.write_table` for the run, and writes the same two rows the importer writes (the run log, then the
pointer), built by the importer's row builder.

- Gated: `plan_status` must be `ready`.
- Output: the pointer's revision and counts only.
