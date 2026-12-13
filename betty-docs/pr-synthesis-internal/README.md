# Synthesis and Internal: slice 4c evidence

Issue: [#153](https://github.com/t3grp/agenticos-betty/issues/153), part of [#122](https://github.com/t3grp/agenticos-betty/issues/122). Branch: `betty-synthesis-internal`, from `betty` at `00d3d2608`. Scope pattern: [#135](https://github.com/t3grp/agenticos-betty/issues/135).

`/betty/synthesis` (M17, the country report) and `/betty/internal` (M19, Source Controls) now render aggregate views. They read only `Betty · agg_synthesis_native` and `Betty · agg_internal_native` through `tables-source.ts`, in the all-sector scope. A sector filter shows an unavailable state. Internal covers SG only, as betty-next's Source Controls does; other countries show an unsupported state. `agg_internal_native` produces SG rows only. It held SEA-scope rows before review: SEA counts are also inside every country's figures, so a published SEA cell beside a country cell lets a reader subtract one from the other and recover a withheld value. No page reads SEA, so the scope is removed. SG also stops counting SEA-wide cards and requirements, so SEA data cannot move an SG figure. betty-next counts SEA-wide items inside SG; this view does not, for privacy.

Panels whose figures cover every country, not only the selected one, carry an **All countries** label: Synthesis Source status and Governance, and Internal Data quality by source family.

When an aggregate table is not in AgenticOS Tables yet, the page shows a "Not available" status, not an error.

## Privacy rules

- Every count under 5, zero included, is withheld. The SQL also withholds the smallest visible cell in any group that holds a small cell, so a total cannot give a hidden value back. The view applies the same under-5 check again (`publishedCount`).
- A country's headcount total is withheld when any of that country's headcount-mix cells is withheld. Otherwise total minus the visible cells gives the hidden cell back (for example 6 total, 5 visible, so 1 hidden).
- A missing source family or finding target becomes the `unspecified` row key, never null. Small `unspecified` rows are withheld as any other row.
- A peer share needs every country's headcount. One withheld headcount withholds every share.
- A source-status `pass` would disclose a zero critical count, so only `warn` shows, and only beside a visible critical count.
- Row-level panels that depend on M12, M16 or M18 owner-scoped rows show a labelled **Gated** state with a link to [#100](https://github.com/t3grp/agenticos-betty/issues/100). No individual rows are exposed.
- Internal row-level panels (Insight card list, Evidence links, Emerging requirements) are **Gated** on #100 in the same way. Only their counts appear, in the aggregate panels beside them.

## Panel-by-panel status map

Status values: **Ported** (source value from an approved aggregate), **Partial** (aggregate shown; the difference is stated), **Gap** (exact missing producer or reason), **Gated** (held for #100).

### Synthesis (betty-next `lib/betty/country-report.ts`)

| Panel                | Status  | Native source / exact gap                                                                                           |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| Included workforce   | Ported  | `headcount/employees`                                                                                               |
| Market demand        | Partial | `marketDemand/postings`: job postings with synthetic seed sources excluded. Stands in for the source demand figure. |
| Readiness            | Gap     | No aggregate producer for readiness in `agg_synthesis_native`.                                                      |
| Actions              | Gated   | M16 owner-scoped action rows, #100.                                                                                 |
| Last updated         | Partial | `freshness/latest`: latest source-file snapshot date. Stands in for the report's own timestamp.                     |
| Workforce shape      | Gap     | Source score uses row-level inputs. No score producer.                                                              |
| Readiness score      | Gap     | As above.                                                                                                           |
| Market pressure      | Gap     | As above.                                                                                                           |
| Action capacity      | Gated   | M16 owner-scoped rows, #100.                                                                                        |
| Evidence quality     | Partial | No score producer. Its aggregate inputs show in Evidence coverage and Governance.                                   |
| Capability advantage | Gap     | Narrative text from row-level content.                                                                              |
| Action lever         | Gated   | M16, #100.                                                                                                          |
| Demand pocket        | Gap     | Narrative text from row-level content.                                                                              |
| Capability gap       | Gap     | Narrative text from row-level content.                                                                              |
| Evidence gap         | Gap     | Narrative text from row-level content.                                                                              |
| Action backlog       | Gated   | M16, #100.                                                                                                          |
| Peer countries       | Partial | Headcount and share per country. No producer for the other peer metrics.                                            |
| Trends               | Gap     | No trend producer.                                                                                                  |
| Intelligence updates | Gap     | Narrative text from row-level content.                                                                              |
| Fundamentals         | Gap     | No fundamentals producer.                                                                                           |
| Headcount mix        | Partial | `headcountMix`, source level order. Substitution: native level counts stand in for the source mix figures.          |
| Capability coverage  | Gap     | No capability-coverage producer.                                                                                    |
| Demand signals       | Partial | `marketDemand` counts only. No producer for signal detail.                                                          |
| Action mix           | Gated   | M16, #100.                                                                                                          |
| Source status        | Partial | `dataStatus`: files, findings, critical; `warn` only (see privacy rules). All countries.                            |
| Evidence coverage    | Partial | Substitution: `evidence` with-link and no-link card counts stand in for the source coverage figure.                 |
| Governance           | Partial | Substitution: `governance` check counts by severity stand in for the source governance figure. All countries.       |
| Conclusion           | Gap     | Narrative text from row-level content.                                                                              |

### Internal / Source Controls (betty-next `fetchInternalContext`, Batch 2 contract order)

Country scope: SG only (`INTERNAL_COUNTRY = "SG"` in `frontend/src/lib/betty/internal.ts`), while betty-next's `internal-context` route accepts SG, TH, MY and ID (`COUNTRY_CODES` in `src/contracts/country.ts`), because a second published scope beside SG would let SG minus that scope give back a small count (the review's SEA-subtraction leak).

| Panel                         | Status  | Native source / exact gap                                                   |
| ----------------------------- | ------- | --------------------------------------------------------------------------- |
| Agent answers                 | Gap     | Generated from row-level content.                                           |
| Insight cards                 | Partial | `cards` counts. Headlines withheld.                                         |
| Insight card list             | Gated   | Row-level card text, #100.                                                  |
| Evidence links                | Gated   | Row-level link text, #100.                                                  |
| Evidence coverage             | Ported  | `coverage`                                                                  |
| Evidence validation           | Ported  | `links` / `validation`                                                      |
| Evidence types                | Ported  | `links` / `evidence`                                                        |
| Source resolution             | Ported  | `links` / `source`                                                          |
| Emerging requirements         | Gated   | Row-level skill names, #100.                                                |
| Requirements by priority      | Ported  | `requirements` / `priority`                                                 |
| Requirements by time horizon  | Ported  | `requirements` / `horizon`                                                  |
| Data quality by source family | Partial | `quality`; zero and `pass` do not show (small-cell rule). All countries.    |
| Source freshness              | Ported  | `freshness`: latest snapshot, latest ingest, files without a snapshot date. |
| Not on this page yet          | Gap     | No producer.                                                                |

## Tables and importer

Two new entries in `scripts/betty/dashboard_tables.yaml`, both keyed `[country_code, sector_scope, slice_key, row_key]`, single SELECTs with no semicolons, imported only through `scripts/betty/import_dashboard_tables.py`. No existing entry changed.

### Dry run: parked

The two new tables are not imported. Their panels show the unavailable state until the AWS `betty_ro` role exists, after which the dry run and import follow. The owner runs:

```bash
SOURCE_DATABASE_URL=<owner supplies> python scripts/betty/import_dashboard_tables.py --dry-run --only agg_synthesis_native
SOURCE_DATABASE_URL=<owner supplies> python scripts/betty/import_dashboard_tables.py --dry-run --only agg_internal_native
```

## Synthetic screenshots

All four retained mobile screenshots have a visible **SYNTHETIC DATA** banner. Data was invented in a preview harness and passes through the real `buildSynthesisData` / `buildInternalData`, with the SQL's suppression rule applied. "Before" is the base commit `00d3d2608` (coming-soon page). "After" is this branch. The preview renders the real shell and page components; it replaces only navigation and the two data hooks, and contacts no backend. The header "Pending" badge is the data-status query with no backend. The Inter font file is not served, so a fallback font shows.

| View      | Before 1440                                 | After 1440                                | Before 390                                 | After 390                                |
| --------- | ------------------------------------------- | ----------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| Synthesis | Removed during privacy review | Removed during privacy review | [before](screens/before-synthesis-390.png) | [after](screens/after-synthesis-390.png) |
| Internal  | Removed during privacy review | Removed during privacy review | [before](screens/before-internal-390.png)  | [after](screens/after-internal-390.png)  |

Four mobile captures remain. The four 1440px captures were removed because their shared navigation contains client branding. The original preview run reported 0 px document overflow and no page errors. Wide tables scroll inside their own panel.

The preview harness (`preview/`) is removed from this branch, so these images cannot be reproduced from the tree. Its last version, used for the after set, is in the history: run `git log -- betty-docs/pr-synthesis-internal/preview` and check out the commit before its removal.

## Checks

The check run on the final head, with each command and exit code, is in the PR body. CI was not run.

### Fixed during this pass

- The panel catalog keys held dots (`hero.includedWorkforce`). next-intl refuses such a namespace (`INVALID_KEY`) and renders key paths; the component tests mock `useTranslations`, so they stayed green. Keys are now nested, and `messages/catalog.test.ts` refuses a dotted key in every locale.
- Gated panels said the same sentence twice. The reason line now carries it, and the notice is the #100 link.
- A withheld cell read "Withheld (<5)". With secondary suppression a withheld cell can hold more than five, so it now reads "Withheld".
- The fixture declared `ingested_at` as `timestamp`; the source column is `timestamptz` (`test_batch2_contracts.py`). With the fixture fixed, the UTC check passes in any session time zone.
