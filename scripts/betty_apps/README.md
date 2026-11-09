# Betty apps loader (Executive page)

Loads the two tables the Executive page reads from AgenticOS Tables: `Betty · dashboard_workforce_scope_rollup`
and `Betty · insight_card_stream`. Refs #39.

- `load_executive_tables.py` wraps `scripts/betty/import_dashboard_tables.py` with `executive_tables.yaml`
  (only the page's columns, SG and SEA insights only, keyed, never pruning).
- `executive_bindings.json` is the page-query manifest for `docs/artifacts.md` "Live data" (2 bindings, limits 1000).
- Ceiling: 1000 rows per table or query, enforced for dry runs and writes. Any oversize, skipped or failed table exits 1.

## Commands

Run from the repository root. Needs `psycopg2-binary` and `pyyaml`. Nothing is read from or written to any host other than the two URLs you pass.

```bash
# 1. Plan only: reads the source, makes no API call. Expect exit 0 and "EXECUTIVE LOAD OK (dry run)".
SOURCE_DATABASE_URL='postgresql://…' python3 scripts/betty_apps/load_executive_tables.py --dry-run

# 2. Write (owner consent first, see below). Re-runs update changed rows in place; they do not duplicate.
SOURCE_DATABASE_URL='postgresql://…' BETTYOS_API_URL=https://bettyos-api.t3.group BETTYOS_TOKEN='<api key>' \
  python3 scripts/betty_apps/load_executive_tables.py --write

# Tests (fixture Postgres from local binaries, fake API; no production host)
python3 -m pytest scripts/betty_apps/tests -v
```

Exactly one of `--dry-run` / `--write` is required. There is no flag to raise the 1000 ceiling.

## Permissions and consent

- `BETTYOS_TOKEN` is an AgenticOS API key of a member who can **create and edit tables** (the importer creates a table
  if it is missing). Use an API key, not a login JWT (it expires in 30 minutes).
- Writes need the owner's consent (Sherman). Run `--dry-run` first and send Ada the output.
- Tables are `org` visibility. The loader never sets a public link.
- No per-user country RBAC. The page's SG/SEA scope is fixed in `executive_tables.yaml`, for everyone who opens it.

## Existing tables and ownership (read before the first write)

- The same names are already imported in full by `scripts/betty/dashboard_tables.yaml`. The loader reuses them by name
  and matches columns by label; it never alters a table's columns.
- `dashboard_workforce_scope_rollup` is keyed by `country_code` in both, so the records line up.
- `insight_card_stream` is **replace mode** in the full importer (content-hash ids, pruned when the source row is gone).
  The loader writes **keyed** ids (`insight_card_id`). Do not run the full importer and this loader on that table
  together: the full importer prunes the loader's records, and the two id schemes duplicate the SG/SEA rows.
  Pick one owner per table.
- `insight_card_id` as the stream's key is **not verified** against the live `betty_workforce` schema (no source access
  here). If the column is absent, the dry run skips that table and exits 1; nothing is written.

## Rollback

- Stop running the loader. The page then shows the last successful write.
- To return to the full import, run `scripts/betty/import_dashboard_tables.py --only insight_card_stream` (and the scope
  table). Its replace mode reconciles the table to the source. Record the change in the PR or issue.
- The loader deletes nothing and never drops a table. Tables are not deleted by any step in this folder.

## What the tests prove

- The config holds exactly the two reads and the labels the page reads (`tests/test_load_executive_tables.py`).
- A dry run reads only the SG/SEA rows (MY is excluded), makes zero API calls, and exits 0.
- A source over 1000 rows is skipped and the wrapper exits 1, for dry runs and writes. For a write, no table is created.
- A write sends only the page's column labels and never the source's `owner_email`. Re-running creates no records. A changed
  row is updated in place (count stays the same).
- The bindings manifest stays within the artifact limits (≤5 bindings, limit ≤1000, labels exact).

## Known limits

- The importer exits 1 on every dry run with rows, because it counts planned rows as unaccounted. The wrapper accepts
  that exit only when unaccounted equals the planned rows (`dry_run_exit_is_expected`). Fixing it in the importer is a
  separate change to `scripts/betty/`, which this folder does not touch.
- The importer exits 0 when it skips a table for size (its `clean` check ignores skips). The wrapper checks the output
  for `SKIPPED` and the summary count, so it does not depend on that exit.
- A binding has one sort. The page's headline tie-break is applied by the page.
