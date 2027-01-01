# bee.write_table

Upserts one staged BEE batch into its pinned table, row by row, through `VirtualTableService`.

- Pinned: the table is set at publish, and `spec_table` names the importer table it writes.
- Gated: `plan_status` must be `ready` (bound from `bee.promote`), so a refused plan never writes. An
  `unchanged` plan completes with zero counts and writes nothing.
- Keyed: each row's operation key derives from the step's idempotency key and the row's external id, so
  a retried step replays rather than repeats.
- Output: counts only (`created`, `existing`). No row leaves this node.
