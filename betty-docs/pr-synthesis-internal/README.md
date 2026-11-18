# Synthesis and Internal: slice 4c evidence

Issue: [#153](https://github.com/t3grp/agenticos-betty/issues/153), part of [#122](https://github.com/t3grp/agenticos-betty/issues/122). Branch: `betty-synthesis-internal`, from `betty` at `00d3d2608`. Scope pattern: [#135](https://github.com/t3grp/agenticos-betty/issues/135).

`/betty/synthesis` (M17, the country report) and `/betty/internal` (M19, Source Controls) now render aggregate views. They read only `Betty · agg_synthesis_native` and `Betty · agg_internal_native` through `tables-source.ts`, in the all-sector scope. A sector filter shows an unavailable state. Internal covers SG only, as betty-next's Source Controls does; other countries show an unsupported state.

## Privacy rules

- Every count under 5, zero included, is withheld. The SQL also withholds the smallest visible cell in any group that holds a small cell, so a total cannot give a hidden value back. The view applies the same under-5 check again (`publishedCount`).
- A peer share needs every country's headcount. One withheld headcount withholds every share.
- A source-status `pass` would disclose a zero critical count, so only `warn` shows, and only beside a visible critical count.
- Row-level panels that depend on M12, M16 or M18 owner-scoped rows show a labelled **Gated** state with a link to [#100](https://github.com/t3grp/agenticos-betty/issues/100). No individual rows are exposed.
- Internal row-level text (card headlines, evidence links, skill names) stays a labelled **Gap**. Only its counts appear, in the aggregate panels beside it.

## Panel-by-panel status map

Status values: **Ported** (source value from an approved aggregate), **Partial** (aggregate shown; the difference is stated), **Gap** (exact missing producer or reason), **Gated** (held for #100).

### Synthesis (betty-next `lib/betty/country-report.ts`)

| Panel | Status | Native source / exact gap |
| --- | --- | --- |
| Included workforce | Ported | `headcount/employees` |
| Market demand | Partial | `marketDemand/postings`: job postings with synthetic seed sources excluded. Stands in for the source demand figure. |
| Readiness | Gap | No aggregate producer for readiness in `agg_synthesis_native`. |
| Actions | Gated | M16 owner-scoped action rows, #100. |
| Last updated | Partial | `freshness/latest`: latest source-file snapshot date. Stands in for the report's own timestamp. |
| Workforce shape | Gap | Source score uses row-level inputs. No score producer. |
| Readiness score | Gap | As above. |
| Market pressure | Gap | As above. |
| Action capacity | Gated | M16 owner-scoped rows, #100. |
| Evidence quality | Partial | No score producer. Its aggregate inputs show in Evidence coverage and Governance. |
| Capability advantage | Gap | Narrative text from row-level content. |
| Action lever | Gated | M16, #100. |
| Demand pocket | Gap | Narrative text from row-level content. |
| Capability gap | Gap | Narrative text from row-level content. |
| Evidence gap | Gap | Narrative text from row-level content. |
| Action backlog | Gated | M16, #100. |
| Peer countries | Partial | Headcount and share per country. No producer for the other peer metrics. |
| Trends | Gap | No trend producer. |
| Intelligence updates | Gap | Narrative text from row-level content. |
| Fundamentals | Gap | No fundamentals producer. |
| Headcount mix | Ported | `headcountMix`, source level order. |
| Capability coverage | Gap | No capability-coverage producer. |
| Demand signals | Partial | `marketDemand` counts only. No producer for signal detail. |
| Action mix | Gated | M16, #100. |
| Source status | Partial | `dataStatus`: files, findings, critical; `warn` only (see privacy rules). |
| Evidence coverage | Ported | `evidence` with-link and no-link card counts. |
| Governance | Ported | `governance` check counts by severity. |
| Conclusion | Gap | Narrative text from row-level content. |

### Internal / Source Controls (betty-next `fetchInternalContext`, Batch 2 contract order)

| Panel | Status | Native source / exact gap |
| --- | --- | --- |
| Agent answers | Gap | Generated from row-level content. |
| Insight cards | Partial | `cards` counts. Headlines withheld. |
| Insight card list | Gap | Row-level card text. |
| Evidence links | Gap | Row-level link text. |
| Evidence coverage | Ported | `coverage` |
| Evidence validation | Ported | `links` / `validation` |
| Evidence types | Ported | `links` / `evidence` |
| Source resolution | Ported | `links` / `source` |
| Emerging requirements | Gap | Row-level skill names. |
| Requirements by priority | Ported | `requirements` / `priority` |
| Requirements by time horizon | Ported | `requirements` / `horizon` |
| Data quality by source family | Partial | `quality`; zero and `pass` do not show (small-cell rule). |
| Source freshness | Ported | `freshness`: latest snapshot, latest ingest, files without a snapshot date. |
| Not on this page yet | Gap | No producer. |

## Tables and importer

Two new entries in `scripts/betty/dashboard_tables.yaml`, both keyed `[country_code, sector_scope, slice_key, row_key]`, single SELECTs with no semicolons, imported only through `scripts/betty/import_dashboard_tables.py`. The YAML diff is additive; no existing entry changed.

### Live dry run: blocked

No live dry run has been run, and nothing has been imported. The importer's `--dry-run` needs `SOURCE_DATABASE_URL`. **AWS path:** a `betty_ro` role on the AWS source database, plus a Key Vault secret that holds `SOURCE_DATABASE_URL` for that role. This setup is blocked: there is no secure path yet to put the role credential into Key Vault, because Azure Ops cannot deliver a file to this Windows T3 host. **OVH fallback:** Betty Lead later clarified that the OVH read-only login is allowed for a read-only comparison, and as a fallback when AWS setup stalls for more than one hour. A run against OVH must be labelled OVH and must not be presented as an AWS result. When a source is available, run:

```bash
SOURCE_DATABASE_URL=... python scripts/betty/import_dashboard_tables.py --dry-run --only agg_synthesis_native
SOURCE_DATABASE_URL=... python scripts/betty/import_dashboard_tables.py --dry-run --only agg_internal_native
```

## Synthetic screenshots

Every image has a visible **SYNTHETIC DATA** banner. Data is invented (`preview/fixtures.ts`) and passes through the real `buildSynthesisData` / `buildInternalData`, with the SQL's suppression rule applied. "Before" is the base commit `00d3d2608` (coming-soon page). "After" is this branch. The preview renders the real shell and page components; it replaces only navigation and the two data hooks, and contacts no backend. The header "Pending" badge is the data-status query with no backend. The Inter font file is not served, so a fallback font shows.

| View | Before 1440 | After 1440 | Before 390 | After 390 |
| --- | --- | --- | --- | --- |
| Synthesis | [before](screens/before-synthesis-1440.png) | [after](screens/after-synthesis-1440.png) | [before](screens/before-synthesis-390.png) | [after](screens/after-synthesis-390.png) |
| Internal | [before](screens/before-internal-1440.png) | [after](screens/after-internal-1440.png) | [before](screens/before-internal-390.png) | [after](screens/after-internal-390.png) |

All eight captures: 0 px document overflow, no page errors. Wide tables scroll inside their own panel.

Reproduce: start `node betty-docs/pr-synthesis-internal/preview/serve.mjs` (after, port 5189), and again with `PREVIEW_PORT=5190 PREVIEW_FRONTEND=<base checkout>/frontend` (before). Then run `node betty-docs/pr-synthesis-internal/preview/capture.mjs`; set `PREVIEW_CHROME` to an installed Chromium when Playwright's pinned one is absent.

## Checks

Run locally on Windows on the final tree. CI was not run. `make` is not installed here, so each step of the `quick-check` job (`make lint-backend`, `make lint-frontend`, the workflow tests) ran on its own.

### T3 quick-check commands

| Command | Result |
| --- | --- |
| `cd frontend && bun run lint` | exit 1: 0 errors, 4 `@next/next/no-img-element` warnings, all in untouched `src/app/apple-icon.tsx`, `icon.tsx`, `opengraph-image.tsx` (present on `betty`) |
| `cd frontend && bunx prettier --check "scripts/**/*.ts" "src/**/*.{ts,tsx}" "e2e/**/*.ts"` | exit 0 |
| `cd frontend && bun run type-check` | exit 0 |
| `cd frontend && bun run check:i18n` | exit 0: "No hardcoded copy in frontend/src. 16284 messages in en.json." |
| `cd frontend && bun run lint:deps` | exit 0 |
| `uv run --directory backend ruff check . ../scripts ../deploy/updater` | exit 0 |
| `uv run --directory backend ruff format . ../scripts ../deploy/updater --check` | exit 0 |
| `uv run --directory backend ty check` | exit 1: 13 diagnostics, all in untouched backend files (`resource` and other POSIX-only APIs on Windows) |
| `uv run --directory backend vulture` / `deptry app cli alembic` | exit 0 / exit 0 |
| `check_backticks.py`, `check_routes.py`, `check_comments.py` | exit 0 each |
| `uv run --directory backend pytest tests/test_ci_workflow.py tests/test_codeql_workflow.py tests/test_ci_changed_scope.py tests/test_ci_parity.py -q -p no:randomly --no-cov` | exit 1: 5 failed, 77 passed. All 5 expect `push`/`pull_request`/`schedule` triggers that #149 removed on `betty`; this branch does not touch workflows. |

### Slice checks

| Command | Result |
| --- | --- |
| `cd frontend && bunx vitest run src/lib/betty src/components/betty src/hooks/use-betty-synthesis.test.tsx src/hooks/use-betty-internal.test.tsx src/lib/onboarding messages/catalog.test.ts` | exit 0: 41 files, 834 tests passed |
| Same new lib, hook and component tests under `--coverage`, scoped to the new files | 100% statements, functions and lines; 100% branches on the lib files |
| `PGLITE_MODULE_PATH=… python scripts/betty/test_synthesis_internal_native.py` (synthetic PGlite facts) | exit 0: "native aggregate checks passed: 193", 76 synthesis and 63 internal records |
| Other `scripts/betty/test_*.py` | all pass except `test_job_family_structure.py::test_query_matches_source_algorithm`, which also fails on `betty`; its YAML entry is unchanged |
| `git diff --check` | exit 0 |

### Fixed during this pass

- The panel catalog keys held dots (`hero.includedWorkforce`). next-intl refuses such a namespace (`INVALID_KEY`) and renders key paths; the component tests mock `useTranslations`, so they stayed green. Keys are now nested, and `messages/catalog.test.ts` refuses a dotted key in every locale.
- Gated panels said the same sentence twice. The reason line now carries it, and the notice is the #100 link.
- A withheld cell read "Withheld (<5)". With secondary suppression a withheld cell can hold more than five, so it now reads "Withheld".
- The fixture declared `ingested_at` as `timestamp`; the source column is `timestamptz` (`test_batch2_contracts.py`). With the fixture fixed, the UTC check passes in any session time zone.
