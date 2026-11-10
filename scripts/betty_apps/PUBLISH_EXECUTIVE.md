# Publish the Executive page (native App)

Refs #39. Prepared source only. Nothing in this file has been run against production. Ada runs every step marked **Ada**.

## Target

- Betty agent: `48458413`
- Org: `9bade54b`
- Title: `Betty Executive Dashboard`
- Source: `scripts/betty_apps/executive_app.html`, served beside the artifact kit `lib/` (`agenticos-3.css`, `agenticos-3.js`, `lucide-1.46.0.min.js`).
- Bindings: `scope_rollup` and `insight_cards`, exactly as in `scripts/betty_apps/executive_bindings.json` (PR #40, SHA `8d9b87bf10acd040c3d33103aef1b9e9fdce5b84`). Limit 1000 each. The page reads only these eight fields per binding.
- The page calls `agenticos.onData(render)`. Outside an App it shows an error by design.

## Prerequisites (Ada)

1. PR #40 is merged to `betty` and the scope table is loaded by `load_executive_tables.py` (see `README.md`). The page shows an error if `scope_rollup` has no SG row or two.
2. The `insight_cards` table is written by the full importer, not by this loader.
3. Betty production is not touched by this PR. `betty-next` stays frozen.

## Steps

1. **Ada** Pure logic check: `node scripts/betty_apps/app_preview/check_executive_app.mjs`. Expect "all passed".
2. **Ada** Visual check on invented data: `node scripts/betty_apps/app_preview/make_preview.mjs <out-dir>`, open `<out-dir>/index.html`, and check 1440 px and 390 px for horizontal scroll.
3. **Ada** Publish a new native App version for agent `48458413` in org `9bade54b`, title `Betty Executive Dashboard`, using the publish flow in `docs/artifacts.md` ("Apps", "Live data"). Record the previous App version number before you publish, for rollback.
4. **Ada** Bind `scope_rollup` and `insight_cards` to the manifest's fields and limits (1000). Do not add bindings.
5. **Ada** Keep visibility **org-only**. Do not create a public link.
6. **Owner consent** The artifact owner decides whether the page may read the bound data. Loading the tables does not grant it. Ada asks the owner; nobody else grants it.
7. **Ada** Live comparison: open the live page and the existing `/betty` dashboard for SG.
   - Source, in scope and excluded must match the SG row of `dashboard_workforce_scope_rollup`. Pending is not a column of that table.
   - Pending must match the `/betty` figure built from the same top-8 insight set: sort the insight cards by severity (descending, ties by headline), take the top 8, then count those whose status does not contain "approved" or "validated" (case-insensitive). The page counts only these eight, as `/betty` does.
   - The page reads up to 1000 rows per binding. `/betty` reads 100. If the two disagree only because of the larger read, record it as a known difference and do not change the page.
   - Do not treat the live numbers as fixed; the page computes them from rows.
8. **Ada** Screenshots of the running App at 1440 px and 390 px. Check: no horizontal scroll, no clipped text, loading/error/empty states readable, keyboard focus visible.

## Rollback

- Restore the prior App version recorded in step 3, or stop publishing the new version. The tables keep their last values.
- The scope table can return to the full import with `scripts/betty/import_dashboard_tables.py --only dashboard_workforce_scope_rollup` (Ada).
