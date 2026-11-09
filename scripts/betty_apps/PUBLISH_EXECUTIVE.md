# Publish the Executive page

Refs #39. The page is `scripts/betty_apps/executive_app.html`. It reads two bindings from `executive_bindings.json`
and needs the loader in `README.md` to have written the scope table first.

## What is published

- `executive_app.html`, served beside the artifact kit `lib/` (`agenticos-3.css`, `agenticos-3.js`,
  `lucide-1.46.0.min.js`, copied from `backend/app/core/catalog/artifact_lib`).
- The page's data comes only from the App data bridge (`agenticos.onData`). Outside an App it shows an error by design.
- No secrets, no tokens, no URLs in the page.

## Steps

1. Pure logic check (no browser, no network):
   `node scripts/betty_apps/app_preview/check_executive_app.mjs`. Expect "all passed".
2. Visual check on invented data: `node scripts/betty_apps/app_preview/make_preview.mjs <out-dir>`, then open
   `<out-dir>/index.html`. At 1440 px and 390 px the page must not scroll sideways.
3. Load the scope table (Ada runs any `--write`, see `README.md`):
   `load_executive_tables.py --dry-run`, then `--write` against production only with Ada's go-ahead.
4. Publish the page as an App through the publish flow in `docs/artifacts.md` ("Live data"). Ada publishes.
   The bindings are `scope_rollup` and `insight_cards`, limit 1000 each.
5. Owner consent: the artifact owner decides whether the page may read the bound data. The loader does not grant it.
6. Live check: the subtitle reads "Singapore · org-only pilot", the four numbers match the scope table's SG row, and the
   footer shows the refresh time in SGT.

## Rollback

- Unpublish the App. The tables keep their last values.
- To return the scope table to the full import, run `scripts/betty/import_dashboard_tables.py --only dashboard_workforce_scope_rollup`.
