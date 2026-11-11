# Betty dashboard parity inventory

**Verdict:** 42 unique dashboard URLs are inventoried: all 19 concrete physical routes plus all 24 registered dynamic paths, with `/action` deduplicated. The source is pinned to commit [`a62994725d609342a580dde06ed108c5a2e61f61`](https://github.com/t3grp/Betty/commit/a62994725d609342a580dde06ed108c5a2e61f61). This is a repository/configuration inventory, not a claim that BettyOS has imported or live-verified those data.

## Scope and status

The source is the frozen `t3grp/Betty` `betty-next/` tree at the commit above. BettyOS target code is the current `t3grp/agenticos-betty` `betty` branch at review base `09b76ad7` (Landscape composition #51). The source contains 20 physical `page.tsx` files below `app/(dashboard)`; one is the `[dashboardModule]` dispatcher and 19 are concrete physical routes. `DASHBOARD_ROUTE_SEGMENTS` has 24 entries. Their union has 42 distinct URLs because `/action` is both a registered segment and a physical static route. `/clients/rp-skills` is a static physical route specially mapped to the clients module, not a generated segment. `/legacy/singapore-baseline` is outside `(dashboard)` and excluded.

The source registry has no URL redirects: `countryReportRedirectForPath` returns `null`. `/landscape` and `/executive-landscape` are separate registered paths that dispatch to M2. `/readiness`, `/skills-gap`, and `/reskilling` are separate M3 routes/views that share `fetchSkillsModule`; they are not URL aliases.

Status is deliberately about feasibility in BettyOS's owner-bound, organization-shared Apps:

- **yes** means the source is static/editorial or the required bounded aggregate/table is present in the target repository/config. It does not mean the table exists in production or was imported.
- **needs aggregate** means source behavior depends on raw, joined, external, or oversized inputs that the target's current bounded bindings do not establish.
- **blocked by per-user country or sector scoping** means the source page relies on user-specific grants, role, country or industry scopes, admin access, or owner-specific content that an organization-shared App cannot safely reproduce as-is.

Target `scripts/betty/dashboard_tables.yaml` is an import plan. Target `docs/betty/dashboard-tables.md` describes configured tables and aggregate replacements. Neither proves live presence, schema, visibility, rows, freshness or matching figures. The only wired target readers are `fetchScopeCountries` and `fetchInsightCards` in [`tables-source.ts`](../frontend/src/lib/betty/tables-source.ts); Executive is the only current live page. Its bindings are `dashboard_workforce_scope_rollup` and `insight_card_stream` in [`executive_bindings.json`](../scripts/betty_apps/executive_bindings.json), both with limit 1,000. The Apps contract allows at most five bindings and reads data with the page owner's access after owner consent; see [`artifacts.md`](artifacts.md#live-data). No destination read or source/destination figure comparison was run for this inventory.

## Route inventory

Source file references below are relative to `betty-next/` at the pinned commit. Query names refer to the named source functions or route services, not a claim that their outputs have been imported. Primary references are [`dashboard-routes.ts`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/components/betty/data/dashboard-routes.ts), [`dashboard-shell-routing.ts`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/components/betty/shell/dashboard-shell-routing.ts), [`[dashboardModule]/page.tsx`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/app/(dashboard)/%5BdashboardModule%5D/page.tsx), [`dashboard-modules.ts`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/dashboard-modules.ts), [`dashboard-queries.ts`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/dashboard-queries.ts), [`dashboard-data-config.ts`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/components/betty/data/dashboard-data-config.ts), [`dashboard-tables.md`](dashboard/dashboard-tables.md), and the source [`app/(dashboard)` tree](https://github.com/t3grp/Betty/tree/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/app/(dashboard)). Per-page physical route files are named by their URL under that tree.

| URL | Source route and panels | Source data/query evidence | BettyOS status | Scope or visibility | Proposed batch |
|---|---|---|---|---|---|
| `/` | `app/(dashboard)/page.tsx`; Executive summary, scope, insight cards | `fetchBettyBootstrapFromTables`; target `tables-source.ts`, `executive_bindings.json` | yes | Two bindings wired; owner consent still applies | Baseline, shipped |
| `/architecture` | `[dashboardModule]/page.tsx`; About Betty | Static module description, `DASHBOARD_ROUTE_METADATA` in `components/betty/data/dashboard-routes.ts` | yes | No row data | Batch 6 |
| `/executive-landscape` | dynamic; registry Executive landscape view; shell dispatch resolves module M2 | `DASHBOARD_ROUTE_SEGMENTS`; `dashboardRouteForPath`; `openDesignModuleForRoute`; `moduleFromPath` in `dashboard-routes.ts` and `dashboard-shell-routing.ts` | yes | Distinct registry path that dispatches to M2. BettyOS renderer PR #50 is pending exact-head review; not live | Existing Landscape track, not shipped |
| `/executive-insights` | dynamic; Executive insights subview | Executive insight payload; `dashboard-modules.ts`, `repositories/governance.ts` | yes | Existing insight binding filters SG/SEA; this subview has not been independently live-verified | Unverified |
| `/executive-maturity` | dynamic; Executive maturity view | `DASHBOARD_ROUTE_SEGMENTS`, `dashboardRouteForPath`, Executive shell rendering | yes | Registered Executive view; the root Executive baseline does not establish this subview is wired or live | Unverified |
| `/executive-ai-first` | dynamic; Executive AI-first view | `DASHBOARD_ROUTE_SEGMENTS`, `dashboardRouteForPath`, Executive shell rendering | yes | Registered Executive view; the root Executive baseline does not establish this subview is wired or live | Unverified |
| `/landscape` | dynamic M2; workforce, pyramid, mix, demographics, role/job families, demand and signals | `fetchLandscapeModule`; `dashboard_country_count_rollup`, `dashboard_demographic_mix_rollup`, `dashboard_service_line_mix_rollup`, `dashboard_worker_type_rollup`, `dashboard_industry_cluster_rollup`, `dashboard_role_family_comparison_rollup`, `dashboard_headcount_derived_insight_rollup`, `dashboard_workforce_scope_rollup`, `agg_dashboard_counts`, `agg_career_pyramid`, `agg_tenure_mix`, `agg_workforce_sector_mix`; `queries/m2-source-payload-rollups.ts` | yes | Country/sector are global dashboard filters, not per-user partitions. Target composition contract is in `scripts/betty_apps/landscape_composition_README.md`; not live-read. `/executive-landscape` is a separate registry path to the same M2 surface | Existing Landscape track (#51 aggregate; #50 renderer review pending) |
| `/readiness` | dynamic M3; readiness, peers, career levels, pillars, learning and evidence | `fetchSkillsModule`; `dashboard_skills_readiness_rollup`, readiness control tables, `agg_career_level_readiness`, `agg_skill_breadth`, `agg_capability_adjacency`, `agg_skills_at_risk`, `agg_evidence_source_mix` | needs aggregate | Global country/sector scope; preserve missing evidence as pending, not zero | Batch 1 |
| `/skills-gap` | dynamic M3 view; demand/supply quadrant, breadth, adjacency, risk, evidence | `fetchSkillsModule`; `agg_market_skill_demand`, `agg_skill_breadth`, `agg_capability_adjacency`, `agg_skills_at_risk`, `agg_evidence_source_mix`; source rank is top 8 then display top 5 | needs aggregate | Distinct registered path/title sharing the M3 contract; scope keys include ALL, country and sector | Batch 1 |
| `/reskilling` | dynamic M3 view; reskilling/readiness transition view | `fetchSkillsModule`; `dashboard_skills_readiness_rollup`, `agg_career_level_readiness`, learning and capability aggregates | needs aggregate | Distinct registered path sharing the M3 contract; field-level parity not established | Batch 1 |
| `/pipeline` | dynamic M4 route; `MarketSignalsRoute` → `market-intelligence-preboardui`; tabs: overview, reviews, market, postings, quality, data-gallery | `fetchMarketModule` / `buildMarketModuleEnvelope`; M4 market sources: `fetchQuadrantRows`, `fetchSectorPulse`, `fetchQuality`, `fetchInsights`, `fetchApprovedMarketInsights`, `fetchMarketSourceRows`, `fetchMarketPostingTotal`, `fetchMarketSectorJobRows`, `fetchM4MarketRows`, `fetchReferenceDatasets`, `fetchM4GlassdoorCountryComparisonRows`; related tables include market source/sector rollups, `market_trends`, `m4_*`, approved insights, review/provenance and reference data. M4 loader also attaches optional `ddssDemand` via `fetchDdssDemandAnalytics` | needs aggregate | `/pipeline` is M4 Market Signals, not DDSS M10. Batch 2 DDSS aggregates are selected supplemental metrics only; full M4 data/render parity is incomplete. M4 market-source coverage overlaps Batch 3 `/market` and should be resolved there | Batch 2, supplemental DDSS contract; full M4 parity overlaps Batch 3, gated |
| `/market` | dynamic M4 route; market intelligence, sector pulse, sources, approved insights | `fetchMarketModule`; `dashboard_market_source_rollup`, `dashboard_market_sector_job_trends`, `market_trends`, `m4_*`, `approved_market_insights`, `human_reviews`, `insight_provenance_links`, `reference_datasets` | needs aggregate | External market, Glassdoor and Notion provenance/freshness; unsupported sections must remain pending | Batch 3, gated |
| `/clients` | dynamic M4 route; client coverage and external company hiring citations | `fetchClientsModule`, `fetchClientMarketRows`; market/company/job and industry rollups | blocked by per-user country or sector scoping | Account/client identity is owner-specific; shared org page cannot imply universal access | Batch 3 only after access decision |
| `/clients/rp-skills` | static special route mapped to clients/M12; RP skills by country | `components/betty/modules/rp-skills.tsx`, scoped route loader and RP demand queries | blocked by per-user country or sector scoping | Route passes normalized country scope; do not publish owner-scoped country rows org-wide | Batch 3 only after access decision |
| `/ddss-sea` | static M10; DDSS demand | `app/(dashboard)/ddss-sea/page.tsx`, `fetchDdssModule` and DDSS query files | needs aggregate | Separate physical route from `/pipeline`; workbook/snapshot gaps remain | Batch 2, gated |
| `/automation` | dynamic M5; Talent Planning, automation exposure and World Tomorrow requirements | `fetchAtpModule`, `fetchWorldModule`; `atp_hc_fact`, `world_tomorrow_requirement_sets`, `world_tomorrow_skill_requirements`, FY27 strategy | needs aggregate | Country-only ATP must stay pending for sector selections; approval/provenance must survive | Batch 4, gated |
| `/scenario` | dynamic M6; scenario inputs and projections | `fetchScenarios`, `buildScenarioItems`; `action_planning_scenarios`, `reference_datasets`, readiness, demand/supply inputs, `atp_hc_fact` | blocked by per-user country or sector scoping | Scenario drafts and planning inputs have owner/approval semantics; read-only bounded contract not proven | Batch 4 only after access decision |
| `/jobs-to-be-done` | dynamic M7; growth themes, deals, sponsors and teams | `fetchM7Module`; M7/account strategy queries, capabilities, skills and source evidence | needs aggregate | Distinct from M5 `/automation`; field contract not wired | Batch 4, gated |
| `/action` | static physical page and registered M8; action planning and recommendations | `fetchActionModule`, `fetchApprovedCountryPlanningInputs`, `loadM6DemandInputs`, `fetchDdssClusterSupplyGap`; `action_planning_scenarios`, `atp_hc_fact`, DDSS and approved-country inputs | blocked by per-user country or sector scoping | Approval-gated inputs and user drafts; no shared write/owner model | Batch 4 only after access decision |
| `/into-the-future` | dynamic M13; SEA future skills, RP, cluster, market and account lenses | `dashboard-modules.ts`, Future Skills query modules, market/RP/cluster rollups | blocked by per-user country or sector scoping | Source explicitly requires `dashboard-skills`, country SEA, industry all; dynamic page access gate | Batch 5 only after access decision |
| `/account-vision` | dynamic M14; assembled account outlook, capabilities, market and planning | account-vision builders; M1/M2/M3/M4/M5/M7 loaders, `people`, capabilities, skills, FY27, ATP, market and provenance | blocked by per-user country or sector scoping | Account/client identity and external/approved inputs cannot be shared under org-only visibility without an access decision | Batch 5 only after access decision |
| `/insights-to-be-tested` | dynamic M15; Singapore early insights and open questions | insights-to-be-tested module and `insight_card_stream`, `insight_provenance_links`, market/workforce evidence | needs aggregate | Preserve validation state, evidence links and Singapore scope | Batch 5, gated |
| `/synthesis` | dynamic M9; executive synthesis/country report, fundamentals, peers, trends, conclusions | `components/betty/modules/country-report.tsx`, `views/country-report-view.tsx`, `lib/betty/country-report.ts`; capabilities, skills, market trends, approved insights, workforce/readiness aggregates | needs aggregate | Country report is selectable by country; bounded full payload not established | Batch 5, gated |
| `/knowledge-graph` | dynamic M11; **hidden** and returns 404 via `HIDDEN_ROUTE_SEGMENTS` | No current reachable body; route exists in registry only | yes | Not a visible dashboard page; preserve hidden/404 state, do not build a replacement | Excluded while hidden |
| `/internal` | dynamic route; Source Controls, quality, governance and source status | `fetchInternalContext`, `fetchInsights`, `fetchWorldRequirements`, `fetchQuality`, `buildAgentQuestions`, `buildDataQuality`; `insight_card_stream`, `insight_cards`, `insight_provenance_links`, `world_tomorrow_requirement_sets`, `world_tomorrow_skill_requirements`, `data_quality_checks`, `data_quality_findings`, `source_files`, `agg_data_quality_by_source_family` | needs aggregate | No admin gate was found in route code. Internal payload must retain validation, freshness and provenance | Batch 2, gated |
| `/ask-betty` | dynamic chat page | `dashboard-routes.ts` maps `chat`; shell `isAskBettyRoute`; conversation/Ask Betty APIs, not a dashboard table contract | blocked by per-user country or sector scoping | User conversations, permissions and chat context are person-bound; don't export into a shared App | Excluded, chat product |
| `/settings` | dynamic SettingsApp; secure team file handoff | settings module and secure upload/link services | blocked by per-user country or sector scoping | Account-specific action surface, not a shared dashboard | Excluded, settings |
| `/ao` | static; agentic operations admin | `aoPageOffered`, `requireDashboardPageAccess`; operational agent service | blocked by per-user country or sector scoping | Access-controlled admin surface | Excluded, admin |
| `/audit` | static; auth audit event search | `searchAuthAuditEvents` in `repositories/auth-sessions.ts` | blocked by per-user country or sector scoping | Admin/audit access; user/security records are not org dashboard data | Excluded, admin |
| `/data-flow` | static; data flow graph and views | `lib/betty/data-flow-graph.json`, `DataFlowViews` | yes | Static repository artifact; not live business data | Batch 6 |
| `/design-gallery` | static; design catalogue | route requires `role: admin` | blocked by per-user country or sector scoping | Admin-only page | Excluded, admin |
| `/devex` | static; action/MCP developer console | action registry, `/api/actions`, `/api/action`, `/api/mcp` | blocked by per-user country or sector scoping | Authenticated tool surface with executable integrations | Excluded, developer console |
| `/help` | static; help content | Static component; route shell returns children for `/help` | yes | No Betty source data | Batch 6 |
| `/library` | static; library list | `LibraryPageContent`; knowledge/library services | blocked by per-user country or sector scoping | Content access depends on library grants/owner; no shared visibility proof | Excluded pending access decision |
| `/library/[id]` | static dynamic detail; one library item | library detail and knowledge services | blocked by per-user country or sector scoping | Same access rule as list; each item has separate visibility | Excluded pending access decision |
| `/market-research` | static; research workspace, evidence and decisions | `requireMarketResearchPageAccess`, `MarketResearchWorkspace`; 47 market-research API routes | blocked by per-user country or sector scoping | Access-scoped, mutable research workspace; not a bounded shared report | Excluded, separate product |
| `/market-research/financials` | static; financial fundamentals | `readAuthorizedFinancials`, financial store; feature flag `FINANCIALS_FUNDAMENTALS_ENABLED` | blocked by per-user country or sector scoping | Feature and authorization gated financials | Excluded, sensitive data |
| `/market-validation` | static; pending market HITL reviews | `fetchPendingMarketHitlReviews`; admin-gated review/action APIs | blocked by per-user country or sector scoping | Admin review surface and decisions | Excluded, admin |
| `/monthly-perspective` | static; fixed Singapore monthly editorial edition in sandboxed `srcDoc` | `lib/betty/monthly-perspective/edition.ts`; embedded HTML, citations and figures | yes | Fixed editorial snapshot, not a live query; retain Singapore/date/source markings | Existing Monthly Perspective track |
| `/room` | static; shared room and board state | `RoomPageContent`, `BoardStatePanel`; room APIs | blocked by per-user country or sector scoping | Requires `agent-mode`, passes user country/industry scopes; room membership is user-specific | Excluded, access decision |
| `/runs` | static; agent run detail/activity | `AgentRunsPageContent`, agent-run APIs | blocked by per-user country or sector scoping | Runs have owner/authorization semantics; URL works though hidden from nav | Excluded, run product |
| `/whats-new` | static; release notes | `lib/betty/whats-new.json`, `WhatsNewPage` | yes | Static content; no nav item but URL serves | Batch 6 |

## Batches and ownership proposal

Batch 1 is exactly **`/readiness`, `/skills-gap`, and `/reskilling`**, sharing M3 source data but retaining three distinct route views. `/` Executive is the existing baseline. Landscape #51 aggregation is merged and renderer PR #50 remains its separate review track. Monthly Perspective is prior work. Neither belongs in this batch.

These are the settled proposed units for three Haiku 5.5 builders. Paths are disjoint. Kai publishes immutable binding names before Juno and Pixel consume the contract.

| Owner | Haiku 5.5 unit and interface | Exact proposed files |
|---|---|---|
| Juno | Readiness App HTML, checker and visual evidence. Consume Kai's binding contract without renaming it. | `scripts/betty_apps/readiness_app.html`; `scripts/betty_apps/check_readiness_app.mjs`; `docs/pr-readiness-app/*` only |
| Kai | Bounded M3 aggregate/import contract and fixture validation. Extend the existing importer configuration, preserving ALL/country/sector grain, pending/null semantics, freshness and provenance. No parallel pipeline. | `scripts/betty/dashboard_tables.yaml`; `scripts/betty/test_skills_composition.py`; `scripts/betty_apps/skills_composition_README.md`; `scripts/betty_apps/skills_app_bindings.json`; `scripts/betty_apps/fixtures/skills_composition.json` |
| Pixel | Skills Gap and Reskilling App HTML, checker and visual evidence. Consume Kai's immutable bindings. | `scripts/betty_apps/skills_gap_app.html`; `scripts/betty_apps/reskilling_app.html`; `scripts/betty_apps/check_skills_views.mjs`; `docs/pr-skills-views/*` only |

Before those units ship, verify destination table existence, org visibility, labels, count and refresh metadata; compare at least two source figures; capture live visual evidence. Owner consent remains required for each published page.

| Batch | Pages | Gate |
|---|---|---|
| 1 | `/readiness`, `/skills-gap`, `/reskilling` | Settled M3 batch; preserve separate route views |
| 2 | `/pipeline`, `/ddss-sea`, `/internal` | Map independent renderers; establish bounded DDSS funnel/workbook aggregates and internal provenance |
| 3 | `/market`, `/clients`, `/clients/rp-skills` | Market provenance plus explicit account and country visibility decision; two client pages remain blocked until then |
| 4 | `/automation`, `/scenario`, `/jobs-to-be-done`, `/action` | Separate M5 from M7; resolve approval, write and owner scope for Scenario and Action |
| 5 | `/into-the-future`, `/account-vision`, `/insights-to-be-tested`, `/synthesis` | Resolve per-user country/sector access and bounded, approved source contracts before publishing |
| 6 | `/architecture`, `/data-flow`, `/help`, `/whats-new` | Static/support content; verify content and navigation only |

Admin, personal, mutable tool and sensitive-data surfaces remain excluded from shared Apps: `/ao`, `/audit`, `/design-gallery`, `/devex`, `/market-research`, `/market-research/financials`, `/market-validation`, `/ask-betty`, `/settings`, `/library`, `/library/[id]`, `/room`, and `/runs`. `/knowledge-graph` remains hidden/404. These are not represented as cleared for organization-wide access.

## Completeness check and limits

Falsifiable claim: at the pinned source commit, this document lists every physical `page.tsx` route under `(dashboard)` and every path emitted by `DASHBOARD_ROUTE_SEGMENTS`, counting each unique URL once and recording the hidden route. This check derives the physical route set and generated path set from git, then compares both sets to the Markdown URL column:

```python
import os, pathlib, re, subprocess

source = os.environ["BETTY_SOURCE_REPO"]
revision = "a62994725d609342a580dde06ed108c5a2e61f61"
files = subprocess.check_output(["git", "-C", source, "ls-tree", "-r", "--name-only", revision, "betty-next/app/(dashboard)"], text=True).splitlines()
physical = set()
for file in files:
    if file.endswith("/page.tsx") and not file.endswith("/[dashboardModule]/page.tsx"):
        route = file.removeprefix("betty-next/app/(dashboard)").removesuffix("/page.tsx")
        physical.add(route or "/")
routes = subprocess.check_output(["git", "-C", source, "show", revision + ":betty-next/components/betty/data/dashboard-routes.ts"], text=True)
block = routes.split("export const DASHBOARD_MODULE_ROUTES = {", 1)[1].split("} as const", 1)[0]
generated = {p for p in re.findall(': *"(/[^"]*)"', block) if p != "/"}
generated.update(re.findall(r'const EXECUTIVE_[A-Z_]+_PATH = "(/[^\"]+)"', routes))
expected = physical | generated
doc = pathlib.Path("docs/betty-dashboard-parity.md").read_text()
documented = {line.split("`", 2)[1] for line in doc.splitlines() if line.startswith("| `")}
print(sum(file.endswith("/page.tsx") for file in files), len(generated), len(expected), len(documented))
print("missing", sorted(expected - documented), "extra", sorted(documented - expected))
assert expected == documented
```

Actual output: physical page files `20`, generated paths `24`, source route union `42`, documented route rows `42`, missing `[]`, extra `[]`. `/action` is the one overlap between the physical and registered sets. The `DASHBOARD_ROUTE_SEGMENTS` definition is in `components/betty/data/dashboard-routes.ts`.

The inventory proves repository source/config coverage only. Imported/live status, row values, full visual parity, page owner consent, and the source production environment flags were not checked. Rollback for this docs-only change is `git revert <PR merge commit>`; it changes no runtime behavior or data.
