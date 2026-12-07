# bee.intake

Validates a BEE Wave 1 export (catalog and pages) with the importer's own checks, and stages each
table's rows in `bee_stage_batches` under an opaque ref.

## Ports

| Port | Kind | Schema | What it carries |
|---|---|---|---|
| `in` | input | none | the payload (`checked_at`, `catalog`, `pages`) |
| `out` | output | `BeeIntakeOutput` | `status` (`planned` or `discarded`), `code`, `revision`, `export`, per-table `counts`, and `stage_refs` |

## Behaviour

- A failed check is a `discarded` output with its code, so a branch can route it. A malformed clock
  is a node failure.
- `checked_at` is the clock for the export and permission age checks, so a run is reproducible.
- No row leaves this node: the output carries counts and refs. A batch is bound to its organization
  and revision and expires after one hour (`bee.stage` default TTL).
