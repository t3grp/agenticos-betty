# Native Automation, Scenario and JTBD: slice 4a evidence

Issue: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Prepared base: `8eb329d8b9c2321b182f48130d0053211c9bc5a8`, branch `betty-automation-scenario`, after #128. Patterns were checked against merged PRs #124, #125, #127 and #128. No fetch, pull, rebase or remote reference refresh was run.

The frozen, read-only source is `t3grp/Betty/betty-next` at `d4f90ae06ebcf8078b2b3ee0fc6d708a11167ff2`, read through `gh api`. Its routes use `TalentPlanningPreBoardUi`, `ScenarioPlanningPreBoardUi` and `JobsToBeDonePreBoardUi`. Native routes are `/betty/automation`, `/betty/scenario` and `/betty/jtbd`.

## Source and native behavior

The pages retain the existing Betty shell, country and sector scope handling, access gate and session-backed Tables helpers. The module registry and onboarding stops include all three pages. Unsupported sector selections show unavailable data, rather than country totals under a sector label.

Automation now opens **Metrics Summary** in the frozen source. Its Overview, Period detail, Career levels and All metrics views read a bundled `sea-fy27-metrics.json.gz` cube. That source spans geography and industry scopes and has no approved imported aggregate producer. Native retains the tab and panel labels, but explicitly shows unavailable data. It does not copy the workbook, substitute annual ATP figures for monthly metrics, or fabricate a cube. **This is a remaining data-parity gap.**

The source's **Previous planning views** disclosure contains the four legacy Talent Planning tabs. Native retains this disclosure and Headcount & ATP, Reinvention Partners, Attrition and Lever Owners tabs. Scenario retains Programme and Headcount model. JTBD uses safe source section keys, titles, counts and source section order for its main tabs. Its nested pipeline controls use FY27 Q1–Q4 and FY28 & beyond.

### Panel mapping

| Module     | Source panel or controls                                                                                                                                                                                          | Native aggregate data or boundary                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Automation | Metrics Summary; Planning scope; Workforce trajectory · FTE; Career mix · ending FTE; Joiners and exits by period · FTE; Attrition by career level · FTE; Period detail; Career-level detail; Fiscal year summary | Explicit missing-producer states for the bundled workbook cube                                                                           |
| Automation | FY27 affordable ceiling; fiscal headcount                                                                                                                                                                         | `agg_planning_native.atpKpis`, latest country ATP source, with separate FY25/FY26/FY27 cells                                             |
| Automation | Affordable ceiling: carried versus new                                                                                                                                                                            | Safe FY27 Ending FTE minus approved Total Joiners, plus Total Joiners; dependent small estimates remain suppressed                       |
| Automation | ATP workforce bridge                                                                                                                                                                                              | Unavailable: the approved planning baseline API has no imported aggregate producer                                                       |
| Automation | Reinvention Partners                                                                                                                                                                                              | `partnerFte`, aggregate Ending FTE by partner and fiscal period                                                                          |
| Automation | Attrition                                                                                                                                                                                                         | `partnerAttrition`, latest country snapshot and least-detailed non-overlapping grain; headcount-weighted three-month rates               |
| Automation | FY27 lever mix; Joiner flow; Joiners by lever                                                                                                                                                                     | Safe `m5.levers` scalar shares; local joiner target; source largest-remainder allocation                                                 |
| Automation | Exits being replaced                                                                                                                                                                                              | Voluntary and involuntary/non-regular shares from safe total and voluntary attrition counts                                              |
| Automation | Lever Owners; named exit and role details                                                                                                                                                                         | Excluded personal and individual records                                                                                                 |
| Scenario   | Strategy and executive summary; Business perspective                                                                                                                                                              | Narrative references containing named accounts or people are excluded                                                                    |
| Scenario   | The plan; Client asks; Big bets; Market positioning; Programme tracker                                                                                                                                            | Explicit missing-producer states; asks, bets and positioning are also pending in the frozen source                                       |
| Scenario   | Skills needed; People short, by skill set                                                                                                                                                                         | Existing `agg_readiness_native`; unique capability rows, safe imported `demand_gap`, with supporting count suppression respected         |
| Scenario   | Build / Buy / Borrow / Rent split                                                                                                                                                                                 | Safe imported five-lever mix, including source Bot share                                                                                 |
| Scenario   | SWOT scenarios                                                                                                                                                                                                    | No imported safe scalar producer; raw narrative and individual scenarios remain excluded                                                 |
| Scenario   | DDSS candidate coverage                                                                                                                                                                                           | Existing `agg_ddss_native.clusterGap`; roles with reported candidates are not confirmed placements or ready capacity                     |
| Scenario   | Estimated roles with candidates; Mix-weighted lead time; lever-to-outcome flow; Coverage by lever; Demand by skill cluster                                                                                        | Frozen numeric simulator formulas applied to safe aggregate inputs; derived small cells are pooled and suppressed                        |
| Scenario   | Future workforce pyramid                                                                                                                                                                                          | Current career counts, in source management-band order; SG reuses `agg_sg_landscape_career`, TH/MY/ID use the new `currentPyramid` slice |
| Scenario   | Scenario cost; Budget by quarter                                                                                                                                                                                  | Unavailable without an imported budget series; no currency or spend is invented                                                          |
| Scenario   | Lever sliders; Balanced, Build-led, Speed-to-market, Cost-guarded presets; horizon; attrition; hiring delay; confidence                                                                                           | Client state only; source rebalancing keeps all five shares at 100%; scope changes reset exploration                                     |
| JTBD       | Theme map                                                                                                                                                                                                         | Safe aggregate theme counts per source section; no individual theme graph or named ownership records                                     |
| JTBD       | Pipeline by theme                                                                                                                                                                                                 | Strict priced-deal sums per safe section, theme and actual horizon; unpriced MOU/TBC strings do not become zero-valued deals             |
| JTBD       | Skill priorities by delivery domain; People by priority                                                                                                                                                           | Explicit missing-producer states for SEA Future Skills priorities and derived M7 target headcount                                        |
| JTBD       | Theme cards; sponsors; teams; named deals; Jump to theme drawer                                                                                                                                                   | Excluded individual and named records                                                                                                    |

Current workforce basis was traced through `build-landscape-section.ts` and `m1-compat-rows.ts`. Current counts occupy the first two pyramid cells; ATP targets add a third cell. Native does not project FY27 ending FTE a second time. Unused future ATP pyramid output was removed.

Counts use grouped integers. Ratios and shares use one decimal percent. Pipeline uses compact USD with at most one decimal, such as `$150M`. Lead time uses at most one decimal in weeks. Missing and withheld values remain distinct. Scenario outputs are estimates from candidate coverage, not placements. Inputs do not create storage, save requests or new persistence.

## New aggregate table

`agg_planning_native` becomes **Betty · agg_planning_native** only after a separately authorized import. It is the only new table definition. All 109 existing definitions and the excluded-source mapping remain unchanged.

| Slice              | Aggregate content                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `atpKpis`          | Country ATP headcount, joiner and attrition counts by fiscal period                                   |
| `atpRates`         | Approved ATP attrition rates, supported by safe counts and the frozen source unit contract            |
| `partnerFte`       | Ending FTE by reinvention partner and fiscal period                                                   |
| `partnerAttrition` | Headcount-supported three-month voluntary and involuntary attrition rates                             |
| `currentPyramid`   | Current employee career-band counts for TH, MY and ID; Singapore reuses its existing career aggregate |
| `levers`           | Build, Buy, Borrow, Rent and Bot percentage shares; no owner or free-form source payload              |
| `themeMap`         | Safe section theme counts, titles and source ordering                                                 |
| `pipelineThemes`   | Priced deal counts and dollar totals by section, theme and horizon; no deal strings                   |

Counts under five, including zero, enter `Other (<5 each)`. A pool is published only at five or more. An unqualified pool causes secondary suppression within its own metric group. Unknown supporting counts also withhold dependent values. Ratios and money follow count suppression. Parent ATP totals and small total-versus-voluntary attrition complements cannot restore hidden cells. There is no table-wide withheld flag.

Top-N tails bound output before Tables paging: up to twelve groups per count family, and up to six JTBD sections and six themes per section/window, with safe pooled/tail groups. The SELECT contains no semicolons and has conservative 90,000-byte serialized-record and 1,000-record guards. Record keys hash redacted payloads. Country snapshot markers also represent empty imports, so retained old records do not become current data.

## Synthetic screenshots

All 20 full-page PNGs render actual source/native components with invented data and visible synthetic-data banners. The source was neither cloned nor modified in its repository. Source files were read with `gh api` into ignored capture scratch space. The native captures include the actual Betty shell and scope control, with query hooks supplied invented aggregate fixtures. Source data reads use invented responses. Authentication and production access were not tested.

The screenshots align ATP, JTBD, DDSS and current-career example figures where those panels share inputs. The source Programme fixture also supplies invented capability gaps. They show the native missing-producer states and aggregate table presentations; they do not establish complete visual parity with source charts, optional narrative panels or live figures.

| View                                | Source 1440                          | Native 1440                          | Source 390                          | Native 390                          |
| ----------------------------------- | ------------------------------------ | ------------------------------------ | ----------------------------------- | ----------------------------------- |
| Automation: Metrics Summary         | [Source](source-automation-1440.png) | [Native](native-automation-1440.png) | [Source](source-automation-390.png) | [Native](native-automation-390.png) |
| Automation: previous planning views | [Source](source-legacy-1440.png)     | [Native](native-legacy-1440.png)     | [Source](source-legacy-390.png)     | [Native](native-legacy-390.png)     |
| Scenario: Programme                 | [Source](source-scenario-1440.png)   | [Native](native-scenario-1440.png)   | [Source](source-scenario-390.png)   | [Native](native-scenario-390.png)   |
| Scenario: Headcount model           | [Source](source-headcount-1440.png)  | [Native](native-headcount-1440.png)  | [Source](source-headcount-390.png)  | [Native](native-headcount-390.png)  |
| JTBD: source section                | [Source](source-jtbd-1440.png)       | [Native](native-jtbd-1440.png)       | [Source](source-jtbd-390.png)       | [Native](native-jtbd-390.png)       |

T3 preview screenshot calls timed out repeatedly with `Preview automation snapshot timed out after 15000ms.` Final captures used isolated headless Chrome. All 20 final pages had no page errors and no document overflow at their requested CSS widths. PNG widths were checked. Preview server, harness files, dependencies and logs remain outside the commit.

## Verification and boundaries

- 27 focused frontend tests passed across the planning adapter, renderer and module registry files. The final adapter regression preserves an imported gap that differs from a recomputed subtraction, and refuses a missing gap.
- 31 PGlite checks passed. More than 2,000 source categories and partner groups produce 102 records, with a largest synthetic record of 478 bytes. Cases cover a small cell among large cells, qualifying pools, secondary suppression, country isolation, stale snapshots, missing supporting counts, dependent rates and prices, complements, current workforce basis, top-N tails and record-size refusal.
- Scoped ESLint, Prettier, TypeScript, and Python-wrapper Ruff checks passed. Existing SQL entries were compared structurally against the prepared base. The new SELECT has no semicolons. `git diff --check` passed.
- The global i18n check still reports 46 existing findings in untouched `frontend/src/app/[locale]/(dashboard)/dev/components/page.tsx`, with no Betty findings. Those files were not changed. Full suites were not run locally. CI evidence belongs to the pushed commit and is reported separately.

Parent review corrected the Metrics Summary entry view, JTBD section tabs and ordering, lever rebalancing, source model defaults and confidence, current-versus-future workforce basis, unknown-count rates, attrition complements and the imported demand-gap contract. This evidence is local synthetic verification, not supervisor or live-data acceptance.

No live import, BettyOS server operation, deployment, merge, publishing, auth change, permission change, existing schema change, client data or per-person data is included. Full data parity still needs approved aggregate producers for the explicitly unavailable panels.

## Account Vision before and after (#157)

**Local harness output. These are not CI artifacts and not a deploy.** Captured on 2026-11-19 with headless Chromium (Playwright 1.63.0) against two local `next dev` servers (Next.js 16.4.2, Node 22.23.4) that share one local backend on `localhost:8000`.

| File | URL | Viewport | Commit |
| --- | --- | --- | --- |
| `before-account-vision-1440.png` | `http://localhost:3110/betty/account-vision` | 1440x900, full page | `betty` at `0d680846d9662af14f84d9c122135d6ace0d820a` |
| `before-account-vision-390.png` | `http://localhost:3110/betty/account-vision` | 390x844, full page | `betty` at `0d680846d9662af14f84d9c122135d6ace0d820a` |
| `after-account-vision-1440.png` | `http://localhost:3120/betty/account-vision` | 1440x900, full page | `cfc99a7ccdd014c21944921430557e77a6c48009` |
| `after-account-vision-390.png` | `http://localhost:3120/betty/account-vision` | 390x844, full page | `cfc99a7ccdd014c21944921430557e77a6c48009` |
| `after-account-vision-singapore-1440.png` | `http://localhost:3120/betty/account-vision?deck=singapore` | 1440x900, full page | `cfc99a7ccdd014c21944921430557e77a6c48009` |
| `after-account-vision-singapore-390.png` | `http://localhost:3120/betty/account-vision?deck=singapore` | 390x844, full page | `cfc99a7ccdd014c21944921430557e77a6c48009` |

The "before" images show the 404 page. On `betty` at `0d680846d`, `account-vision` is not a Betty module, so the route answers "Page not found". The "after" images show the default Asia Oceania deck and the Singapore deck.

### Commands

```bash
git worktree add --detach <temp-dir> origin/betty          # base checkout, removed afterwards
cd <temp-dir>/frontend && bun install --frozen-lockfile    # no package-lock.json; a node_modules junction failed under Turbopack
npx next dev -p 3110                                       # base
cd <this-worktree>/frontend && npx next dev -p 3120        # head
node capture.cjs <frontend-dir> <base-url> docs/pr-automation <before|after> <route>,<name> ...
```

`capture.cjs` stayed outside the repository. It signs in the way `frontend/e2e/auth.setup.ts` does (the `E2E_OWNER_EMAIL` / `E2E_OWNER_PASSWORD` defaults from `frontend/e2e/helpers.ts`), waits for the Account Vision `h1` (`[data-tour="betty-account-vision"]`, or "Page not found" on the base), and takes a full-page PNG at each viewport.

### Limits

- Headless browser, this machine's local data and dev servers. No production data, CI run or deployment.
- The bootstrapped owner had only a personal workspace, which the Betty access gate refuses. The harness created one team workspace named `Betty` in the local database through the product's `POST /orgs` and selected it through `org-storage`. That workspace stays in the local database.
- The release-notes dialog was dismissed before capture. The dashboard shell scrolls an inner container, so the harness let that container grow to its content before the full-page capture. The floating "Insight" chip and assistant button are part of the live shell and remain visible.
- Account figures show their withheld state because no data source is connected locally.
