# bee.promote

Checks a planned intake against the importer's publish gates and reads each staged batch through
its ref. It writes nothing.

## Gates, in order

1. The intake was planned (a discarded intake is refused with its code).
2. The intake has its export, revision and refs.
3. The active revision is still the one planned against (`active_revision_changed`).
4. Each ref is this organization's, this revision and table, and not expired (`STAGE_*` codes).

The output is `ready` with the refs and counts, `unchanged` when the intake is the revision already
active (the writers then write nothing and the pointer records the newer check), or `refused` with a
code. Each write step is bound to the status, so a refused plan fails the run before any write.
