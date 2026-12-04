# bee.intake

Validates a BEE Wave 1 export (catalog and pages) and stages its rows. It writes
nothing: promotion is a separate step with its own gates.

## Ports

| Port | Kind | Schema | What it carries |
|---|---|---|---|
| `in` | input | none | the payload (`checked_at`, `catalog`, `pages`) |
| `out` | output | `BeeIntakeOutput` | `status` `planned` or `discarded`, the `code`, the `revision`, per-table `counts`, and the staged `rows` |

## Behaviour

- Checks are the importer's own (`app.services.bee_import`), with the table spec
  packaged beside it. A failed check is a `discarded` output with its code, so a
  branch can route it; a malformed input is a node failure.
- `checked_at` is the clock for the export and permission age checks. It is an
  input so a run is reproducible.
- The rows in `out` are the synthetic or staged BEE rows. They are kept in the run
  output, so a live run needs the run-output retention decided before it is enabled.
