# research.guard

Releases observation rows through `app.services.betty_research_guard.publish_research_rows`.

- Input: `rows` (observation rows, synthetic in tests).
- Output: `rows` the guard released (withheld rows keep no figure), `dropped` (blocked rows).
- A `ResearchGuardError` returns `status: refused`, `code: guard_error`; nothing is released.
- Held names come from the backend-packaged files (`app/services/betty_held_names/`) or the env overrides.
- Writes nothing. Macro rows without an integer `n` are withheld, not counted.
