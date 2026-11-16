# Pipeline and Clients: slice 3b evidence

Issue: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Prepared branch: `betty-pipeline-clients`. The clean starting HEAD was exactly `aea86a5770d749b654f863ae14f21a0fc752ecc0`. No fetch, pull, importer, live dry run or remote update was run before editing.

## Source and permitted scope

Frozen source: `t3grp/Betty` at `dfcf2ca7283fb3ad8b7a31cd571f74e8e527849a`. Source files were read through GitHub's content API without changing the source checkout.

The actual [route dispatcher](https://github.com/t3grp/Betty/blob/dfcf2ca7283fb3ad8b7a31cd571f74e8e527849a/betty-next/components/betty/shell/dashboard-shell-routing.ts) maps `/market`, `/pipeline` and `/clients` to `m4`. The [shell](https://github.com/t3grp/Betty/blob/dfcf2ca7283fb3ad8b7a31cd571f74e8e527849a/betty-next/components/betty/shell/dashboard-shell.tsx) renders `MarketSignalsRoute`, which loads `market-intelligence-preboardui.tsx`. The numbered navigation labels M07/M08 do not identify distinct source renderers. `/clients/rp-skills` maps separately to M12 and is excluded.

Pipeline retains the shared source's six tabs: Overview, Employer Reviews, Talent Flow & Sentiment, Job Postings, Signal Quality and All charts. Its panels, scalar aliases, count/percentage/rating/pay formats and country comparisons reuse the native Market implementation from the previous slice. The complete existing panel map remains in [Market evidence](../pr-market/README.md#panel-to-data-map).

The user explicitly chose aggregate sector coverage for Clients, with named-client comparisons marked unavailable. Clients therefore has these three panels:

| Panel                      | Existing slice       | Values                                                   |
| -------------------------- | -------------------- | -------------------------------------------------------- |
| Job posting figures        | `postingKpis`        | Postings, companies, sources and skills                  |
| Company coverage by sector | `companySectorSplit` | Companies grouped by sector                              |
| Sector hiring demand       | `sectorPulse`        | Postings and share of postings by sector and role family |

The source's `queries/client-market.ts` and `buildClientsModule` were inspected. They match named clients and companies from person-based inputs. They are not used. Matched-client counts, client workforce, highest-demand client, named-client comparisons and client role lists remain unavailable. The page says so explicitly.

## Tables, access and privacy

**No new aggregate tables or SELECT entries.** Both pages reuse **Betty · agg_market_native**. This existing table contains bounded, suppression-aware aggregate objects by country, slice and snapshot. Its schema and SQL are unchanged. Clients requests only `postingKpis`, `companySectorSplit`, `sectorPulse` and scope markers at the Tables query boundary. Its adapter also limits output to those three slices.

The existing shared shell, `betty:view` access gate, Tables client, session, query keys and snapshot rules remain in use. Onboarding has a stop for each new route. The sources do not produce sector-filtered populations. Unsupported sector selections return unavailable, rather than presenting country totals as a sector subset.

The reused SQL pools small cells into qualifying `Other (<5 each)` groups and applies per-group secondary suppression. Complementary review and salary cells remain protected individually. Country populations are disjoint, and there is no additional country-total/sector-subset publication. Hidden count inputs also withhold dependent scores. Each source slice has top-N plus a pooled tail, the full projection remains below 2,000 records, and serialized UUID-keyed records must remain below 90,000 bytes. The SELECT contains no semicolons. No table-wide unsafe flag was added.

## Synthetic comparison screenshots

Every image has a visible synthetic-data banner. Native captures render the actual shared shell, page component and adapters against the same invented `market-fixtures.ts` inputs used by the previous slice. They do not certify authenticated access, live figures or a live import.

**Source provenance:** the source images are reused, unmodified captures from `docs/pr-market/`, already present at the prepared base. They show the same frozen M4 renderer used by both source routes. They are reference captures, not a fresh source application run. Clients intentionally differs because the user selected the safe sector-only scope.

| Comparison              | Source 1440px                                            | Native 1440px                                       | Source 390px                                            | Native 390px                                       |
| ----------------------- | -------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- |
| Pipeline overview       | [Source](screens/source-shared-overview-1440.png)        | [Native](screens/native-pipeline-overview-1440.png) | [Source](screens/source-shared-overview-390.png)        | [Native](screens/native-pipeline-overview-390.png) |
| Pipeline postings       | [Source](screens/source-shared-postings-1440.png)        | [Native](screens/native-pipeline-postings-1440.png) | [Source](screens/source-shared-postings-390.png)        | [Native](screens/native-pipeline-postings-390.png) |
| Clients sector coverage | [Shared source](screens/source-shared-postings-1440.png) | [Native](screens/native-clients-1440.png)           | [Shared source](screens/source-shared-postings-390.png) | [Native](screens/native-clients-390.png)           |

The native preview was checked at both widths. Document width did not overflow. Wide data tables and the mobile module navigation scroll within their own containers. Captures show the viewport; long pages continue below it. The [mobile lower capture](screens/native-clients-excluded-390.png) shows the Clients exclusion notice. The first blank browser screenshot was discarded and replaced with a visually inspected capture.

To reproduce the isolated native preview after installing the repository's frontend dependencies, run `node docs/pr-pipeline/preview/serve.mjs`. It creates an ignored dependency link beside the preview if needed. Open `/betty/pipeline?country=SG` or `/betty/clients?country=SG` at the printed loopback URL. The harness replaces only navigation and the data hook with synthetic fixtures. It does not contact a backend or change product runtime configuration.

## Checks and evidence

### T3 worker-reported

- `bunx vitest run src/lib/betty/market.test.ts src/lib/betty/modules.test.ts src/components/betty/betty-market.test.tsx src/lib/onboarding/tour.test.ts`: exit 0, **325 tests passed**. Log: `work/logs/final-targeted-20261116-201914-b7373a77.log`.
- `python scripts/betty/test_market_native.py` with the existing local PGlite module: exit 0, **214 checks passed**. Log: `work/logs/pglite-clients-20261116-204014-99f0fd13.log`.
- Full frontend typecheck, scoped ESLint and scoped Prettier passed. Type log: `work/logs/typecheck-20261116-201939-837cf290.log`. ESLint log: `work/logs/eslint-20261116-202121-e71385ca.log`.
- Global `bun run check:i18n`: failed on **46 existing findings**, all in untouched `frontend/src/app/[locale]/(dashboard)/dev/components/page.tsx`. No Betty or onboarding findings. Log: `work/logs/i18n-20261116-202151-14fff1aa.log`. These baseline errors were not changed.

### Independently verified by the parent

- `bunx vitest run src/lib/betty/market.test.ts src/components/betty/betty-market.test.tsx src/lib/betty/modules.test.ts`: exit 0, **32 tests passed**. Log: `work/logs/parent-focused-20261116-202456-4b16aeb9467b480bb24ef9034ff5627d.log`.
- `python scripts/betty/test_market_native.py`: exit 0, **214 checks passed**. The Pipeline fixture contains **2,404 ranked source rows** and produces **87 aggregate records**. A separate Clients fixture has **2,255 companies and postings across 452 sectors**, producing **125 aggregate records** with a maximum imported record of **1,246 bytes**. Its three selected slices remain bounded, totals reconcile through top groups and Other, and the 3+2 pool qualifies. Removing the two-row cohort hides the remaining small pool and a complement while leaving unrelated cells visible. The tests retain existing panels and totals, test qualifying and hidden pools, prove deterministic bounds and check per-record serialized size. New regressions check every slice and every serialized record, and exclude person-based client inputs. Log: `work/logs/parent-clients-pglite-20261116-204100-6fc77f6aeeb64ecd97c11209ccf9c6c2.log`.
- Reviewed the actual diff and frozen route dispatchers. Native browser checks found no document overflow at 1440px or 390px. Synthetic numbers match the shared fixture, including 360 postings, 25 companies, 8 sources and 40 skills on Clients.
- An independent Astra privacy review found no concrete defect in this slice. It inspected the allowlists, shared suppression contracts, tests and parent logs. It did not rerun tests, inspect live data or exhaustively audit inherited SQL.

Full application suites, authenticated end-to-end acceptance and live reconciliation were not run. No server, authentication, permission, existing table schema, importer or deployment change is included. Local scratch logs are not committed and are removed with the completed worktree. CI status is reported separately for the pushed commit.
