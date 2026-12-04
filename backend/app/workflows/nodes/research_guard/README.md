# research.guard

Reads the staged observations by ref, releases them through `publish_research_rows`, and stages the
release under a new ref. Input: `upstream_status` (must be `ok`), `stage_ref`, `checked_at`.
Output: `status`, `stage_ref`, and `counts` (observations, released, dropped, missing_count, small_count).

- Withheld rows keep no figure. `missing_count` means no integer `n` (the guard's own label is
  `small_count`, so this step computes the reason from the input). `small_count` means under the floor.
- A blocked row is dropped and counted in `dropped`.
- A guard error returns `status: refused`, `code: guard_error`; nothing is released.
- Held names come from the packaged files (`app/services/betty_held_names/`) or the env overrides.
- No row appears in the output.
