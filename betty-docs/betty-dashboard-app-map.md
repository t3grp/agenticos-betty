# Betty dashboard to BettyOS App: inventory and mapping

Package 1 of [#39](https://github.com/t3grp/agenticos-betty/issues/39) (decision comment: [2026-11-13](https://github.com/t3grp/agenticos-betty/issues/39#issuecomment-6853230223)). Status: draft for review. Nothing here is built, imported or published.

## 1. Scope and method

- Goal: the whole betty-next dashboard becomes one native BettyOS App, read-only on data. Bridget gets an `edit` grant (layout and text), never `edit_data`.
- Source of truth, read-only: `t3grp/Betty` `main` at `184e86aa6a3dc1c8719fcb9a093fd3bca559ca9b`, folder `betty-next/app/(dashboard)`, module list in `betty-next/components/betty/data/dashboard-routes.ts`. t3grp/Betty is frozen and was not changed.
- Target side: `t3grp/agenticos-betty` branch `betty` at `87d98a41`: `docs/artifacts.md`, `scripts/betty/dashboard_tables.yaml`, `scripts/betty/import_dashboard_tables.py`, `scripts/betty_apps/betty_dashboard_bindings.json`.
- Method: code read only (file paths, table names, counts of UI blocks). No database or running app was queried, so every record count below is unverified (see section 7).
- Table names written as `name` exist in `dashboard_tables.yaml`. Names marked **NEW** are proposals; they do not exist and need a `query:` entry plus a source check in a later package.

## 2. Counts

| What | Count |
|---|---|
| Module ids in `DASHBOARD_MODULE_ROUTES` | 21 |
| URL segments served by `/[dashboardModule]` | 24 (20 module paths plus `executive-landscape`, `executive-insights`, `executive-maturity`, `executive-ai-first`) |
| Of those, hidden (`notFound`) | 1 (`knowledge-graph`) |
| Of those, overridden by a static page | 1 (`action`) |
| Further static routes (not a module id) | 17 |
| `page.tsx` files under `(dashboard)` | 20 (root, `[dashboardModule]`, 18 static). #39 lists 21: `/clients` has no `page.tsx`; it is served by `/[dashboardModule]`. |
| Inventory items (21 modules plus 17 routes) | 38 |
| Items that map to an App page | 25 |
| Items that stay out of the App | 13 |
| App pages (each at most 5 bindings) | 13 (12 bound, 1 static) |
| New aggregate Virtual Tables proposed | 12 |

## 3. App model and limits (from `docs/artifacts.md`)

- An App is one served page. Each version is one self-contained HTML document. Betty's views are sections inside one document, selected by URL hash, not separate Apps.
- Limits: "A page has at most 5 bindings", "Bindings per page: 5", "Records per binding: 1,000". A binding `limit` is at most 1,000 (default 1,000).
- Visibility: org-only, no public link. Viewers read with the page owner's access after the owner consents. Per-user country, industry and role scopes are out of scope (F18).
- `edit` lets a person manage the page; it does not approve data sharing. `edit_data` gives standing consent for query changes, so Bridget must not get it. A binding or query change published by an `edit` holder waits for the owner's consent.
- Importer defaults (`import_dashboard_tables.py`): 100,000 rows per table, 1 GiB storage, 1,000,000 bytes per record, 5,000 aggregate rows. A table over a limit is skipped, never truncated. The aggregate default (5,000) is above the 1,000-record binding limit, so a table the importer accepts can still be too large to bind.

## 4. Inventory and mapping

Page ids (PG01 to PG13) are defined in section 5. "Cover" shows what merged work already provides: **#63** (combined Betty Dashboard App, head `b7359a2`), **#46** (Monthly Perspective, Pixel), **#58** (pipeline and DDSS renderers, Kai). All three are merged; their checks are fixture checks, not live acceptance.

### 4.1 Modules (21)

| ID | Module and route | App view and page | Virtual Tables needed | Cover | Flag |
|---|---|---|---|---|---|
| M01 | exec `/` (also `/executive-insights`, `/executive-maturity`, `/executive-ai-first`) | Executive: Summary on PG01. Maturity and AI-first on PG01b (#90) | `dashboard_workforce_scope_rollup`, `insight_card_stream`; **NEW** `agg_m1_attrition_retention`, `agg_m1_hiring`, `agg_m1_competitive_offer` (from the `m1_*` fact tables), `agg_m1_ai_reference` (from `reference_datasets`, PG01b) | #63: Summary only. Maturity and AI-first: #90. | Entitlement scope only |
| M02 | architecture `/architecture` (About Betty) | Static content view. PG13 | none (5-row static table in the component) | none | none |
| M03 | landscape `/landscape` (and `/executive-landscape`, which the shell resolves to this module) | Landscape: composition and mix tabs. PG02, PG03 | PG02: `agg_dashboard_metrics_by_sector`, `agg_job_family_structure`, `agg_landscape_composition`, `dashboard_country_count_rollup`, `dashboard_service_line_mix_rollup`. PG03: `dashboard_worker_type_rollup`, `dashboard_demographic_mix_rollup`, `dashboard_industry_cluster_rollup`, **NEW** `agg_industry_heatmap` (merges `dashboard_industry_heatmap_column_rollup` and `_count_rollup`), `dashboard_role_family_comparison_rollup` | #63: Workforce Landscape view with 3 bindings. #63 says it does not cover M2's full shape, mix, risk and Reinvention Partner surface. | Inputs derive from person rows; outputs are grouped |
| M04 | readiness `/readiness` | Skills: readiness view. PG04 | `dashboard_skills_readiness_rollup`, `agg_career_level_readiness`, `agg_skill_breadth`, `agg_capability_adjacency`, `agg_skills_at_risk` | #63: M3 Skills Readiness with 1 binding (`dashboard_skills_readiness_rollup`) | Person-derived inputs, grouped output |
| M05 | skills-gap `/skills-gap` | Same M3 component and loader as M04. PG04 | as M04 | #63: Skills Gap view (same 1 binding) | as M04 |
| M06 | reskilling `/reskilling` | Same M3 component, learning tab. PG05 | `dashboard_learning_capability_rollup`, `agg_learning_completion_monthly`, `agg_learning_completion_coverage`, `agg_interventions_learning_by_level`, `agg_evidence_source_mix` | #63: Reskilling view reads only the readiness rollup; learning tables are not bound | `learning_enrolments` is person-level; use the grouped tables only |
| M07 | pipeline `/pipeline` | M4 renderer, pipeline tabs. PG08 | per #58's own manifest (not re-designed here) | #58 (Kai): partial fixture renderers. Live M4 bindings unverified. | Review rows (see M18) |
| M08 | clients `/clients` | M4 renderer, clients tab. PG06 | `dashboard_market_source_rollup` plus the PG06 tables in section 5. betty-next also has a separate clients loader that reads person rows to build 20 grouped client aggregates; no existing table covers it (see Q5). | none | Loader reads person rows; output is 20 grouped rows |
| M09 | knowledge `/knowledge-graph` | not migrated | none | none | Hidden: the page returns `notFound` before any loader runs |
| M10 | scenario `/scenario` | Scenario planning view. PG09 | see PG09; source `scenario_lever_targets` and `betty_ingestion.country_section_*` are not in the importer list | none | Planning-input rows; grouped via NEW tables only |
| M11 | automation `/automation` (Talent Planning) | Talent planning view. PG09 | `agg_world_tomorrow_requirements`, `action_planning_scenarios`; **NEW** `agg_atp_headcount_summary`, `agg_scenario_lever_targets`, `agg_planning_baseline` | none (#63 lists M5 as "Not migrated yet") | No employee-level display found |
| M12 | jtbd `/jobs-to-be-done` | Growth themes view. PG11 | `fy27_business_line_strategy`; **NEW** `agg_jtbd_growth_themes`, `agg_future_skills_account_summary` | none (#63: "Not migrated yet") | **Row-level**: deals with sponsor and team owners (see section 6) |
| M13 | into-the-future `/into-the-future` | Future skills view. PG11 | **NEW** `agg_sea_fy27_cluster_lens`. The loader reads a bundled dataset (`sea-fy27-skills-v19.ts`), not SQL, so the importer needs a new source. | none | **Row-level** account and skill rows; counts unknown |
| M14 | account-vision `/account-vision` | Static content view. PG13 | none (fixed content in `lib/betty/account-vision*.ts`) | none | none |
| M15 | insights-to-be-tested `/insights-to-be-tested` | Static content view. PG13 | none (fixed content in `lib/betty/early-insights.ts`, 10 findings) | none | none |
| M16 | action `/action` (static page overrides the dynamic route) | Action planning view. PG10 | `action_planning_scenarios`, `agg_career_pyramid`, `agg_interventions_learning_by_level`; **NEW** `agg_action_owner_grid` | none | **Row-level**: role-level watchlist rows from `demand_roles` |
| M17 | synthesis `/synthesis` | Executive synthesis. PG10 | `agg_dashboard_counts`; derives from other modules' payloads, so it should read summary tables, not re-query | none | Derived; chapter lists have no visible cap |
| M18 | market `/market` | M4 renderer, market tabs. PG06, PG07 | PG06: `agg_sector_pulse`, `agg_market_posting_total_by_sector`, `agg_market_source_by_sector`, `agg_market_skill_demand`, `dashboard_market_source_rollup`. PG07: `m4_ranked_signals`, `m4_sentiment_signals`, `m4_talent_flow`, `m4_competitor_watch`, `m4_tension_scores` | #58 covers pipeline structure only. Market tabs not covered. | **Row-level**: raw job-posting table view (25 per page, max 100) and review rows (`m4_glassdoor_reviews`) |
| M19 | internal `/internal` (Source Controls) | Source Controls. PG12 | `insight_card_stream`, `agg_data_quality_by_source_family`, `agg_world_tomorrow_requirements`, `agg_insight_provenance`, `agg_source_freshness_by_family` | #63: Source Controls view, 5 bindings | In betty-next this route renders the M1 executive component, not a dedicated Source Controls page. #63's view is a different surface. Needs a decision (section 7). |
| M20 | chat `/ask-betty` | not an App page | none | none | **Per-user**: chat sessions and messages, free text. This is F1/F9, not a dashboard. |
| M21 | settings `/settings` | not an App page | none | none | **Per-user**: uploads, role-gated settings tabs. App feature. |

### 4.2 Further routes (17)

| ID | Route | App view and page | Virtual Tables needed | Cover | Flag |
|---|---|---|---|---|---|
| R01 | `/ao` | Static content view. PG13 | none (fixed `ACCOUNT_VISION` data) | none | none |
| R02 | `/audit` | not in the App | none | none | **Row-level**: `rbac_audit_events`, individual actor and event rows, limit 100. See section 6. |
| R03 | `/clients/rp-skills` | Future skills view. PG11 | **NEW** `agg_rp_skills_matrix` (from `future_skills_skill` and `future_skills_account`, not in the importer list) | none | Skill rows; no person rows |
| R04 | `/data-flow` | Static content view. PG13 | none (static JSON graph, 73 table entries) | none | none |
| R05 | `/ddss-sea` | DDSS. PG08 | existing `agg_ddss_*` tables, per #58 | #58 (Kai) | Role-level demand rows, up to 5,000 (above the 1,000 limit); 3 evidence tables are row-level. Use the `agg_ddss_*` tables only. |
| R06 | `/design-gallery` | not in the App (recommended) | none | none | Internal component reference, 22 panels |
| R07 | `/devex` | not in the App (recommended) | none | none | Internal action registry, 4 actions |
| R08 | `/help` | Static content view. PG13 | none (11 static field cards) | none | none |
| R09 | `/library` | not in the App | none | none | **Per-user**: `saved_artifacts` and shares. F12, native Apps. |
| R10 | `/library/[id]` | not in the App | none | none | **Per-user**: saved documents, versions, shares. F12. |
| R11 | `/market-research` | not in the App | none | none | Stays on Betty (F15). Project state, free text, writes. |
| R12 | `/market-research/financials` | not in the App | none | none | Stays on Betty (F15). |
| R13 | `/market-validation` | not in the App | none | none | **Writes**: human-review queue (up to 50 cards) records decisions and audit rows |
| R14 | `/monthly-perspective` | Static content view. PG13 | none (embedded HTML edition) | #46 (Pixel): Singapore edition App, merged | none |
| R15 | `/room` | not in the App | none | none | **Per-user**: rooms, messages, writes. F14, phase 3. |
| R16 | `/runs` | not in the App | none | none | **Per-user**: agent runs, events, approvals, writes. F10, phase 2. |
| R17 | `/whats-new` | Static content view. PG13 | none (static JSON, 169 entries); optional **NEW** `whats_new` table | none | none |

## 5. Page grouping (within 5 bindings and 1,000 records per page)

One page is one published document. Because the documented cap is 5 bindings per page, the dashboard becomes 14 linked pages, not one page with 14 groups of views (see blocker B1). Views on a page may share bindings; the sum of distinct bindings on a page must stay at 5 or fewer.

| Page | Contents | Distinct bindings | Existing | NEW | Cover |
|---|---|---|---|---|---|
| PG01 Executive | M01 Summary view | 5 | 2 | 3 | #63 partial (Summary). Maturity and AI-first: PG01b (#90) |
| PG01b Maturity and AI first | M01 Maturity and AI-first views | 1 | 0 | 1 | #90 |
| PG02 Landscape: composition | M03 landscape, `/executive-landscape` | 5 | 5 | 0 | #63 partial (3 of 5) |
| PG03 Landscape: mix and industry | M03 remaining tabs | 5 | 4 | 1 | none |
| PG04 Skills: readiness and gap | M04, M05 | 5 | 5 | 0 | #63 partial (1 of 5) |
| PG05 Skills: reskilling and learning | M06 | 5 | 5 | 0 | none |
| PG06 Market and clients | M08, M18 market tabs | 5 | 5 | 0 | none |
| PG07 Market signals | M18 signals tabs | 5 | 5 | 0 | none |
| PG08 Pipeline and DDSS | M07, R05 | per #58 | per #58 | per #58 | #58 (Kai) |
| PG09 Planning and scenario | M10, M11 | 5 | 2 | 3 | none |
| PG10 Action and synthesis | M16, M17 | 5 | 4 | 1 | none |
| PG11 Growth and future skills | M12, M13, R03 | 5 | 1 | 4 | none |
| PG12 Source Controls | M19 | 5 | 5 | 0 | #63 (5 of 5) |
| PG13 Static content | M02, M14, M15, R01, R04, R08, R14, R17 | 0 | 0 | 0 (1 optional) | #46 for R14 |

Notes:
- 13 NEW tables: PG01 3, PG01b 1, PG03 1, PG09 3, PG10 1, PG11 4. PG07's five `m4_*` tables are plain tables, not aggregates; if any exceeds 1,000 records it needs a NEW aggregate in place of it.
- PG02 and PG03 together need 7 rollup tables for M03; `dashboard_headcount_derived_insight_rollup` has no page yet. Open question: bind it through a NEW merged table or `insight_card_stream`.
- PG04 and PG05 share one source component in betty-next, so the split is a limit workaround, not a product split.
- #63's own manifest declares 15 bindings; its six active views reference 10 distinct Virtual Tables by name. The gap of 5 is not reconciled here.

## 6. Row-level and per-user flags (cannot be aggregate-only)

| Item | Why | What can be done |
|---|---|---|
| R02 `/audit` | Individual actor and event rows (`rbac_audit_events`), not scoped to one actor, limit 100 | Aggregate counts by action and decision lose the event detail. Keep as native admin (F22) or leave on Betty. Decision needed. |
| M20 chat, R09/R10 library, R15 room, R16 runs, M21 settings | Per-user state, free text, writes | Not Virtual Table pages. Native BettyOS features (F1/F9, F12, F14, F10) or stay on Betty. |
| R13 `/market-validation` | Writes decisions and audit rows | Keep out of the App. |
| R11/R12 market research | Project state, free text, writes | Stays on Betty (F15). |
| M16 action watchlist | Role-level rows from `demand_roles` | Bind grouped tables only; the watchlist table needs an owner decision. |
| M18 raw posting table view | Individual job-posting rows | Drop that tab from the App. |
| M07/M08/M18 review rows | `m4_glassdoor_reviews` and the employee-reviews loader return review text rows | Aggregate sentiment only. |
| R05 DDSS evidence tables | Role-level rows, up to 5,000 | Use `agg_ddss_*` only (#58). |
| M12 jtbd | Deals with sponsor and team owners are person-linked rows | Counts per theme only unless the owner approves a row-level table. |
| M13 into-the-future | Account and skill rows from a bundled dataset | Aggregate by cluster and lens. |
| All dynamic modules | betty-next checks per-user country and industry entitlements through `access.entitlements` | Out of scope (F18). In BettyOS every viewer sees what the page owner can see. This is a behaviour change for people who today see one country or industry only. Noted for the owner's consent. |

## 7. Blockers, decisions and open questions

**B1. Binding cap (decision needed).** `docs/artifacts.md` says 5 bindings per page. Merged #63 puts 15 bindings in one App, and its README says the combined App needs a server-side cap of at least 15 (its body says "within the planned cap of 20"). Under the documented limit #63 cannot be published as one page. Options:
- A) Keep every page at 5 bindings or fewer and link the 14 pages with one shared menu. No platform change. Recommended.
- B) Raise the server-side binding cap so the dashboard can be one page. This is a platform setting change and needs approval first.

**B2. Record limits unverified.** No live row counts were read. The importer can report counts with `--dry-run`; that needs read access to the database, which this work does not have. Set `--max-agg-rows 1000` for any table that will be bound.

**B3. 13 NEW tables and 6 unimported sources.** The proposed tables need `query:` entries. PG01b's `agg_m1_ai_reference` now has its `query:` entry (#90). Their sources are not in `dashboard_tables.yaml`: `future_skills_*`, `scenario_lever_targets`, `planning_baselines`, `betty_ingestion.country_section_*`, `job_postings` and `market_companies`, plus the bundled SEA FY27 dataset and the whats-new JSON. A later package adds them.

**B4. Maturity and AI first on PG01b (#90).** PG01 keeps its five bindings. PG01b binds one table, `agg_m1_ai_reference`, with one row per reference item. That keeps PG01b at one binding, within the five-binding cap, with no platform change. The 1,000-item limit counts all countries together. The aggregate tests cover the cap on synthetic data. Live counts are not checked (B2).

**Open questions**
- Q1. M19: betty-next `/internal` renders the M1 executive component under the title Source Controls. Keep #63's richer Source Controls view as the target, or copy betty-next's behaviour?
- Q2. R06 `/design-gallery` and R07 `/devex` are developer references. Recommendation: leave them out of the App. Lead decision.
- Q3. R02 `/audit`: native admin (F22), aggregate counts, or stay on Betty?
- Q4. Where `agg_*` and `dashboard_*` rollups already exist, confirm with Ada that they match betty-next's own queries before any page is built on them.
- Q5. M08: a client-coverage aggregate (from `market_companies`, `job_postings` and `people`) would be a 13th NEW table and a 6th binding on PG06. Decide whether to drop that tab, merge it into an existing PG06 table, or move one PG06 table to another page.

## 8. Evidence and limits of this document

Read (code only):
- t3grp/Betty `main` `184e86aa6a3dc1c8719fcb9a093fd3bca559ca9b`: `betty-next/app/(dashboard)/[dashboardModule]/page.tsx`, `betty-next/components/betty/data/dashboard-routes.ts`, the (dashboard) folder listing (including the `clients` folder), and the module and route components and loaders listed in section 4, by three read-only scans.
- t3grp/agenticos-betty `betty` `87d98a41`: `docs/artifacts.md`, `scripts/betty/dashboard_tables.yaml` (90 entries: 46 keyed, 15 replace, 29 aggregate queries), `scripts/betty/import_dashboard_tables.py`, `scripts/betty_apps/betty_dashboard_app.html` and `betty_dashboard_bindings.json`, `betty-docs/betty/dashboard-tables.md`.
- PRs #46, #58 and #63 on agenticos-betty: states and bodies read through the GitHub API. All three are merged (#63 at head `b7359a2fbc1aad6b739ba930c9e9988a6d0e8668`). Their checks are fixture checks.

Corrections to the #39 table:
- #39 lists 21 route files; there are 20. `/clients` (P6) has no `page.tsx`.
- #39 and an earlier note describe #46 and #58 as open. Both are merged.

Not checked: live row counts; the running BettyOS App; owner consent; any per-binding record size; the contents of the six `betty-next` loaders beyond table names; whether each existing `agg_*` query matches betty-next's own query. Table names, file paths and counts are the only data in this file. No client or business data was copied.
