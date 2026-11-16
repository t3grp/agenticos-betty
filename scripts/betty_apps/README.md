# Betty apps loader (Executive page)

Refs #39. Two tables back the Executive page: `Betty · dashboard_workforce_scope_rollup` and
`Betty · insight_card_stream`. This folder changes only one of them.

| Table | Owner | What this folder does |
|---|---|---|
| `dashboard_workforce_scope_rollup` | this loader (keyed by `country_code`) | upserts the page's 8 columns, never prunes |
| `insight_card_stream` | the full importer (`scripts/betty/`, replace mode) | preflight only: checks it exists, is org-visible, is at most 1000 records, and has the labels the page reads. Never writes. |

Why: the full importer gives each insight row a content-hash id and prunes rows that left the source. A keyed
writer would add a second id scheme, keep removed insights, and keep stale validation status. So insight freshness
comes from the full importer alone.

## Files

- `load_executive_tables.py`: preflight, then the importer for the scope table only. Exit 0 or 1.
- `executive_tables.yaml`: the one table the importer reads (a `query:` over `betty_workforce`, `key: [country_code]`).
- `executive_bindings.json`: the page's query manifest for `docs/artifacts.md` "Live data". Two bindings, each
  `fields` a map of page field to column label, limit 1000, validated against the backend `BindingRequest` in tests.
- `run_checks.sh`: pinned dependencies in a fresh venv, ruff, then the test suite. Fails without Postgres binaries.
- `tests/test_load_executive_tables.py`: the fixture tests (below).

## Commands

Run from the repository root. Both modes need `SOURCE_DATABASE_URL`, `BETTYOS_API_URL` and `BETTYOS_TOKEN`, because
the preflight reads the destination first.

```bash
# 1. Dry run: preflight (read-only GETs) and source read. No writes. Expect "EXECUTIVE LOAD OK (dry run)".
SOURCE_DATABASE_URL='postgresql://…' BETTYOS_API_URL=https://bettyos-api.t3.group BETTYOS_TOKEN='<api key>' \
  python3 scripts/betty_apps/load_executive_tables.py --dry-run

# 2. Write: same preflight, then upserts the scope table. Re-runs update changed rows in place.
SOURCE_DATABASE_URL='postgresql://…' BETTYOS_API_URL=https://bettyos-api.t3.group BETTYOS_TOKEN='<api key>' \
  python3 scripts/betty_apps/load_executive_tables.py --write

# 3. Checks (needs Postgres binaries: devbox with-postgres does it). Writes the full log to .betty-apps-checks.log.
devbox with-postgres bash scripts/betty_apps/run_checks.sh
```

Exactly one of `--dry-run` / `--write` is required. There is no flag to raise the 1000 ceiling.

## Preflight (both modes, read-only)

For every table `executive_bindings.json` reads, the loader refuses (exit 1, nothing imported) when:

- the table is not in AgenticOS Tables. The loader never creates a table; run the full importer first;
- its visibility is not `org`;
- it holds more than 1000 records (the destination ceiling);
- it lacks a column label a binding names.

## Permissions and consent

- `BETTYOS_TOKEN` must be allowed to write Tables records. The importer can also create a missing table, so use a token
  whose scope you have checked. The preflight never creates a table itself.
- Table-import permission is separate from artifact owner consent. Consent is the artifact owner's decision to share
  bound data with a page. It is not needed to load a table, and loading does not grant it.
- Production actions (any `--write` against production, any change to the full importer's run) are Ada's, under the
  standing restriction. This folder adds no approval step of its own.
- Tables are `org` visibility. The loader never sets a public link and never changes visibility.

## Ownership and freshness

- `dashboard_workforce_scope_rollup` is keyed by `country_code` in both this loader and the full importer, so the
  record ids line up. A country that leaves the source stays in the table until the full importer changes it, because
  keyed loads never prune. This is the full importer's behaviour too.
- `insight_card_stream`: the full importer is the only writer. The page's freshness is that importer's last run.
  Do not run this loader against that table; it does not write it.
- Binding sort is by `severity_score` only. The page breaks ties by headline itself (`frontend/src/lib/betty/tables-source.ts`).

## Rollback

- Stop running the loader. The scope table keeps its last written values.
- To return the scope table to the full import, run `scripts/betty/import_dashboard_tables.py --only dashboard_workforce_scope_rollup`.
- Nothing in this folder deletes records or tables.

## What the tests prove (`tests/test_load_executive_tables.py`, 14 tests)

- The config reads only the scope rollup, and its columns equal the bindings' scope labels. `internal_note` is not read.
- The bindings validate against the backend `BindingRequest` (filters, sort, limit, dict fields). The labels appear in the page's source.
- Dry run with a destination seeded like the full import: zero writes, exit 0.
- Two writes over a destination seeded with full-import records: no table created, no duplicate, the `SG`/`MY` records
  updated in place (same ids), the second run changes nothing, the insight table is byte-identical, and every write
  carries exactly the 8 page labels (no `owner_email`, no `internal_note`).
- Refusals before any write: missing insight table, missing scope table (not created), insight table not org-visible,
  a missing label, a destination over 1000 records, and a source over 1000 rows.
- Missing mode, or missing API settings in either mode, are refused.
- The importer's dry-run exit 1 is accepted only when unaccounted equals planned rows; every other failure shape is flagged.

The tests run against a throwaway Postgres 16 and an in-process fake of the Tables routes. The fake is seeded with
records shaped like the full import, and every call is recorded. The fixture data is invented.

## Known limits

- Not run against a live source or the live API. The expected SG counts supplied in the brief are unverified and are not in the code.
- The importer exits 1 on every dry run with rows, because it counts planned rows as unaccounted. The wrapper accepts that exit
  only when unaccounted equals the planned rows. Fixing it is a separate change to `scripts/betty/`, which this folder does not touch.
- The importer exits 0 when it skips a table for size. The wrapper checks the output for `SKIPPED` and the summary count instead.
- The insight table's source size is limited by the full importer, not by this loader. The loader checks only the destination.

## Betty Dashboard

`betty_dashboard_app.html` combines the migrated executive summary, Workforce Landscape, skills readiness, Skills Gap,
Reskilling and Source Controls views behind one menu and one shared country/sector scope bar. Its 15 bindings are the
union of `executive_bindings.json`, `landscape_app_bindings.json`, `skills_app_bindings.json` and
`batch2_bindings.json`; `insight_cards` uses the compatible Batch 2 field-map superset. The server-side artifact
binding cap must be set to at least 15 before publishing.

The current M2 Talent Landscape and other unmigrated menu entries show “Not migrated yet” and name their required
source tables. The smaller Workforce Landscape view stays under More because it does not cover the full current M2
shape, mix, risk and Reinvention Partner surface. The standalone Apps and manifests remain available for rollback.

Run `node scripts/betty_apps/check_betty_dashboard_app.mjs` for the combined App fixture and contract checks. The
dashboard's fixture values are synthetic; they are not evidence of live data. Rollback by reverting the dashboard PR;
the existing Apps remain published until they are retired separately.

## PG01 Executive (BettyOS page 1)

`pg01_executive_app.html` is the first BettyOS page for #39. It binds five tables through `pg01_executive_bindings.json`: `scope_rollup` and `insight_cards`, which already exist, and the three `agg_m1_*` aggregates in `scripts/betty/dashboard_tables.yaml`. The Summary panels read all five.

Maturity and AI first are on PG01b (`pg01b_maturity_ai_app.html`, see the next section). PG01 shows "Not on this page yet." for both, because it binds no reference datasets.

- Fixture: `fixtures/pg01_executive.json` is synthetic. It is not evidence of live data.
- Node check (manual; no CI job runs it): `node scripts/betty_apps/check_pg01_executive_app.mjs` prints `all passed`.
- Aggregate tests: `BETTY_APPS_REQUIRE_PG=1 python -u -m pytest scripts/betty_apps/tests/test_pg01_executive_aggregates.py -v -rs`. The tests start a temporary Postgres cluster, so the Postgres tools must be on `PATH`. With the flag set, missing Postgres fails the run instead of skipping it.
- Preview: `node scripts/betty_apps/app_preview/make_pg01_executive_preview.mjs <out-dir>`, then open `<out-dir>/index.html`.

Limits:

- Each aggregate returns at most 1000 groups. Above that, its query fails, so the importer reports FAILED and writes nothing for that table in that run. A `LIMIT` would drop groups without a sign, so none is used.
- Rates are 0-1 ratios in the source. They show as the ratio times 100, with one decimal. betty-next's M1 formatter does the same (checked at t3grp/Betty 29eafce3). Live values are not checked.
- The importer never prunes keyed rows. The page reads only each country's newest `as_of_date`.
- Hiring cells with a count under 5 are suppressed. The SQL sets them to NULL, the page shows `<5`, and the country total leaves them out.
- Live row counts and owner consent for the three aggregates are not verified.

## PG01b Maturity and AI first (BettyOS page 1b)

`pg01b_maturity_ai_app.html` shows Maturity and AI first (#90). It binds one table, `ai_reference`, through `pg01b_maturity_ai_bindings.json`. The table is `Betty · agg_m1_ai_reference`, defined in `scripts/betty/dashboard_tables.yaml`. It reads the three `m1.ai-*` reference datasets (betty-next migration 071) and returns one row per item. Row kinds and columns are in `betty-docs/betty/dashboard-tables.md`.

- Fixture: `fixtures/pg01b_maturity_ai.json` is synthetic. It is not evidence of live data.
- Node check (manual; no CI job runs it): `node scripts/betty_apps/check_pg01b_maturity_ai_app.mjs` prints `all passed`.
- Aggregate tests: `BETTY_APPS_REQUIRE_PG=1 python -u -m pytest scripts/betty_apps/tests/test_pg01b_maturity_ai_aggregates.py -v -rs`. The tests start a temporary Postgres cluster and load `fixtures/reference_datasets_schema.sql`, so the Postgres tools must be on `PATH`.
- Preview: `node scripts/betty_apps/app_preview/make_pg01b_maturity_ai_preview.mjs <out-dir>`, then open `<out-dir>/index.html`.

Limits:

- The aggregate returns at most 1000 items in total, across all countries. Above that, its query fails with `over 1000 groups: N`, and the importer writes nothing for the table in that run.
- Each run stamps its rows with one `refreshed_at`. The importer never prunes keyed rows, so the page shows only the newest stamp.
- A country with an estimated row shows an estimate note.
- Live row counts and owner consent for `agg_m1_ai_reference` are not verified.

## PG02 Landscape composition (BettyOS page 3)

`pg02_landscape_app.html` is the PG02 composition page for #39. It reads five grouped tables through `pg02_landscape_bindings.json`: `agg_dashboard_metrics_by_sector`, `agg_job_family_structure`, `agg_landscape_composition`, `dashboard_country_count_rollup` and `dashboard_service_line_mix_rollup`. The page has overview, composition and job-family sections. The manifest uses direct query columns, has no filters and keeps every binding at 1,000 rows. Keep the App org-only and do not create a public link.

- Fixture: `fixtures/pg02_landscape.json` contains placeholder country and job labels with invented counts. It is not live data.
- Node check: `node scripts/betty_apps/check_pg02_landscape_app.mjs` runs the fixture assertions and prints `all passed`.
- Preview: `node scripts/betty_apps/app_preview/make_pg02_landscape_preview.mjs <out-dir>`, then open `<out-dir>/index.html`.
- Screenshots: `app_preview/screenshots/pg02_landscape/pg02_landscape_1440x900.png` and `app_preview/screenshots/pg02_landscape/pg02_landscape_390x900.png`. These are fixture renders from Chrome headless through Puppeteer Core. Chrome's direct `--screenshot` window-size flag used a 500px minimum viewport here, so Puppeteer set the exact 390px viewport.

Limits:

- A null count shows `<5`; a null share shows `Hidden`. Returned zeroes stay zero. Job-family totals and Other counts use only visible buckets and show `(partial)` when suppressed buckets affect the result.
- Top-N selection and row order use raw counts. Partial totals do not show the hidden value. Shares use raw denominators. Service-line rollup rows can persist with old row hashes beside keyed rows after the #95 mode change.
- The page has not been loaded with live tables, published, or checked for owner consent. Publishing is blocked by #96.


## Singapore app (#101)

Executive uses PG01 and PG01b; Landscape uses PG02. Readiness (M04) and
Skills gap (M05) share all five readiness slices, as map section 4 specifies.
Reskilling (M06) shows the five learning slices. Pipeline (M07) shows demand status
and supply stages. Clients (M08) shows client demand and company postings. Market
(M18) shows sector hiring, posting sources, skills demand and six signal slices.
Review sentiment contains grouped counts and average ratings, never review text.
Other data views say "Coming next".
The third binding is `agg_sg_skills_learning`, with `view_id`, `slice_key`,
`country_code`, JSON-text `payload`, and limit 1000. The fourth binding,
`agg_sg_market`, has the same four fields and limit. There are exactly four bindings.
Market headings and field labels use readable in-file maps. Null market counts
show `<5`; null market averages are omitted. No totals are inferred from hidden cells.
Payloads are parsed once; array payloads are also accepted. Empty slices show
"No rows yet." Count nulls show `<5`. Skills nulls show `Hidden`; market dimension
nulls show `Unspecified`. Market averages with null values are omitted. Zero stays `0`.
No totals, filters, sorting controls or network calls are added.

At widths up to 480 px, the current view button opens a vertical link menu.
Selecting a link or pressing Escape closes it. Hash routing and aria-current remain.
Fixtures are synthetic. No live import or publish is performed; #96 blocks publishing.

Run `node scripts/betty_apps/check_betty_sg_app.mjs` from the repository root.
Add `--screenshots` to save the three skills tabs and Pipeline, Clients and Market
at 1440x900 and 390x900,
plus the open menu at 390x900 under `app_preview/screenshots/betty_sg/`.
The check uses Puppeteer Core and local Chrome (`CHROME_PATH` can select it).
It checks both document and body widths. Before images are in `before/`.
