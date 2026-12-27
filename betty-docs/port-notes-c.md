# BettyOS port — Stream C: Market + Planning + Future/Action (port-notes-c)

Builder C. Branch `feat/bettyos-port-c-market-planning`, base `betty`.
Source: `t3grp/Betty` `main` @ `65386ff79dbaa1160180f65b910a914375e5ffd4`.
BettyOS: `t3grp/agenticos-betty` `betty` @ `0d680846d9662af14f84d9c122135d6ace0d820a`.
Both heads re-verified 2026-11-21; neither had moved when this branch was cut.
Audit: `~/workspace/bettyos-gap-audit/GAP_AUDIT.md` (§1, §2, §3 rows 7, 8, 10,
11, 12, 13, 14, 16, 18, §6). 0 of 21 modules exact at audit; this stream does
not claim any module exact until its per-module figure comparison is done.

## What this stream owns (disjoint from Streams A and B)

- Market / pipeline / clients / ddss-sea: `betty-market.tsx`,
  `betty-market-panel.tsx`, `lib/betty/market.ts`, `market-panels.ts`,
  `market-fixtures.ts`, `hooks/use-betty-market.*`, plus new dedicated
  components `betty-market-depth.tsx`, `betty-pipeline.tsx`,
  `betty-clients.tsx`, `betty-ddss-sea.tsx` and new pages
  `betty/market/page.tsx`, `betty/pipeline/page.tsx`, `betty/clients/page.tsx`,
  `betty/ddss-sea/page.tsx`.
- Scenario / automation / jtbd: `betty-planning.tsx`,
  `betty-planning-inputs.tsx`, `betty-planning-metrics.tsx`,
  `betty-planning-panel.tsx`, `lib/betty/planning.ts`, `planning-panels.ts`,
  `planning-derived.ts`, `planning-simulator.ts`, `planning-fixtures.ts`,
  `hooks/use-betty-planning.*`, plus new dedicated components
  `betty-scenario.tsx`, `betty-automation.tsx`, `betty-jtbd.tsx`, hook
  `use-betty-scenario-drafts.ts`, and new pages `betty/scenario/page.tsx`,
  `betty/automation/page.tsx`, `betty/jtbd/page.tsx`.
- Into-the-future / action: `betty-future-action.tsx`,
  `betty-future-action-panel.tsx`, `lib/betty/future-action.ts`,
  `hooks/use-betty-future-action.*`, plus new dedicated components
  `betty-into-the-future.tsx`, `betty-action.tsx` and new pages
  `betty/into-the-future/page.tsx`, `betty/action/page.tsx`.
- Account-vision (LAST, composite): page `betty/account-vision/page.tsx`
  only. The Stream C skeleton (`betty-account-vision.tsx`,
  `lib/betty/account-vision.ts`, hook `use-betty-account-vision.ts`) was
  dropped in the 2026-11-22 merge of `betty`: betty's full Account Vision
  from #160 (deck switch, Singapore view, figures withheld) now serves the
  route instead.
- This file (`betty-docs/port-notes-c.md`).

Shared files this stream does NOT touch (registry / i18n / route entries it
needs are listed in §5 instead): `frontend/src/lib/betty/modules.ts`,
`frontend/src/app/[locale]/(dashboard)/betty/[module]/page.tsx`,
`frontend/messages/en.json`, betty-shell / header / module-nav / access-gate,
`lib/betty/api.ts`, `tables-source.ts`, `types.ts`, `scope.ts`, `format.ts`,
and every file owned by Stream A (`betty-executive*`, `betty-synthesis*`,
`betty-internal*`, `betty-architecture*`, `betty-insights*`) or Stream B
(`betty-readiness*`, `betty-landscape*`).

## Known divergences (documented decisions, not silent changes)

1. **MY in scope in BettyOS, out of scope in Betty Next (#400).** BettyOS
   scope includes MY; Betty Next `IN_SCOPE_COUNTRY_CODES` is SG/TH/ID. This
   port does not change scope handling.
2. **BettyOS gates on `tables:view`, not per-user entitlements.** Betty Next
   gates every page by `access.entitlements` (country/industry/role-family/
   feature scopes, redaction, export policy); the app-map doc flags the
   BettyOS behaviour ("every viewer sees what the page owner can see") as
   needing owner consent. The `into-the-future` SEA gate (feature
   `dashboard-skills`, country SEA, industry `all`) is therefore NOT enforced
   in BettyOS — the new `BettyIntoTheFuture` renders an explicit SEA-gate note
   instead of rewiring auth. Owner decision needed before this can be exact.
3. **DDSS-SEA is a module id in BettyOS, a static page in Betty Next.**
   Source: `/ddss-sea` → m10 → `modules/ddss-demand.tsx` (1,436 lines), not a
   module in `DASHBOARD_MODULE_ROUTES`. BettyOS serves it as module id
   `ddss-sea` via `BettyMarket`. Recommendation: either demote it back to a
   static page (`betty/ddss-sea/page.tsx` already exists in this stream as the
   dedicated page — the registry id is the remaining deviation) or keep the id
   as a documented deviation. This stream does NOT silently change the
   registry; the decision is the owner's.
4. **No Betty backend in BettyOS.** 0 Betty endpoints; all reads go through
   the generic Tables API. Source endpoints with no BettyOS equivalent are
   marked pending, not faked: market raw-tables read
   (`/api/dashboard/market/raw-tables`), sentiment word cloud
   (`/api/dashboard/market/sentiment-word-cloud`), market-outlook run (POST
   `/api/dashboard/market-outlook`), the planning API (12 routes in source),
   scenario persistence, approved country planning inputs
   (`fetchApprovedCountryPlanningInputs`), interventions-by-level API
   (`/api/dashboard/interventions-by-level` — aggregate slice exists, the API
   does not), and the future-skills API (3 routes; into-the-future has no
   imported aggregate producer at all).
5. **No frontend image ships.** `bettyos.t3.group` still serves stock upstream
   frontend 1.52.0; no change in `frontend/` reaches the live host until a
   `bettyos-frontend:<sha7>` image is built and shipped
   (`scripts/bettyos-frontend-image.sh`). Blocker, not a code step.
6. **Fixtures are synthetic only.** No real Betty/Accenture production data,
   no secrets, no production settings in git.

## Per-module status (updated as work lands)

| Module          | Source                                                                  | Verdict                   | What is present / missing                                                                                                                                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| market          | M4, 6 tabs (overview\|reviews\|market\|postings\|quality\|data-gallery) | still partial             | 6-tab module split out of the shared `BettyMarket`; panels from `agg_market_native`. Present: job postings, Glassdoor reviews, talent-flow/sentiment, signal-quality, data-gallery (all panels). Pending: sentiment word cloud, market-outlook run, raw-tables read. No figure comparison done yet. |
| pipeline        | M4 alias path                                                           | still partial             | Distinct view + page; postings-first tab order; same M4 panels. Source is the same M4 module, so parity tracks `market`.                                                                                                                                                                            |
| clients         | M4 alias path, `fetchClientsModule`                                     | still partial             | Distinct view + page: client coverage vs external company hiring citations, aggregate sector coverage only. No client-identity data contract exists in Tables; named-client rows are excluded. Needs an account/country visibility decision before it can go further.                               |
| ddss-sea        | Static page → m10, `ddss-demand.tsx`                                    | still partial             | Dedicated component + page; DDSS tabs/panels from `agg_ddss_native`. Routing identity diverges from source (see §3 above).                                                                                                                                                                          |
| scenario        | scenario-mission-control, ?tab=programme\|headcount-model               | still partial             | Dedicated component + page; programme + headcount-model tabs, simulator inputs local-only. Mission-control workspace sections present as read-only; drafts are browser-local only; server persistence + planning API pending.                                                                       |
| automation      | talent-planning, 4 tabs                                                 | still partial             | Dedicated component + page; headcount & ATP, reinvention partners, attrition, lever owners (4 tabs). Lever-owner workflow shows pending owner state (no named owners in any aggregate). Draft/conflict-recovery pending (no planning API).                                                          |
| jtbd            | jtbd, growth themes, deals, sponsors/owners, per-country sections       | still partial             | Dedicated component + page; theme sections + FY27/FY28 horizons. Ranked theme pipeline and page totals; quarterly pipeline, theme map and skill priorities need an import. Named sponsors/owners/deals excluded.                                                                                    |
| into-the-future | SEA FY27 Future Skills, 5 tabs, SEA-gated                               | still partial             | Dedicated component + page; 5 tabs (country\|rp\|cluster\|account\|navigate) + 4 skill lenses (lead\|ap27\|pipe\|soft) as UI state. No aggregate producer: all lenses pending data. SEA gate not enforced (see §2).                                                                                 |
| action          | action-planning, scenarios + interventions                              | still partial             | Dedicated component + page; readiness/watchlist/owners/interventions/future tabs; interventions-by-level aggregate (SG only) present. Workforce shape for every country; the other tabs are SG only. No action registry execution.                                                                  |
| account-vision  | account-vision-view + parts + Singapore view                            | present (from betty #160) | Full Account Vision from betty #160 via the 2026-11-22 merge (deck switch `?deck=singapore`, Singapore view, figures withheld until the data source is connected). The Stream C skeleton is dropped; no Stream C code serves this module any more.                                                  |

## Required registry / i18n / route entries (for the owner / integrator — NOT in this stream's diff)

These are the entries the shared files need before the new pages are fully
wired. This stream documents them here instead of editing the shared files.

### `frontend/src/lib/betty/modules.ts`

- Add `"account-vision"` to `BETTY_MODULE_IDS` (Betty Next registry order:
  after `into-the-future`) and to `BETTY_BUILT_MODULES`.
- Note: `ddss-sea` stays in the list as a documented deviation (see §3); do
  not remove it without the owner decision.

### `frontend/src/app/[locale]/(dashboard)/betty/[module]/page.tsx`

- Add `account-vision` dispatch: `if (module === "account-vision") return
<BettyAccountVision />;` (import from
  `@/components/betty/betty-account-vision`).
- Note: the new static pages (`betty/market`, `betty/pipeline`,
  `betty/clients`, `betty/ddss-sea`, `betty/scenario`, `betty/automation`,
  `betty/jtbd`, `betty/into-the-future`, `betty/action`,
  `betty/account-vision`) win over the `[module]` dispatch in Next.js; the
  dispatch remains the fallback for any of those routes if a static page is
  removed.

### `frontend/messages/en.json` — `betty.modules`

- `account-vision`: `{ "title": "Account Vision", "description": "Where we
win, buy/build/borrow/rent, and market positioning across Asia Oceania." }`

### `frontend/messages/en.json` — new keys used by this stream

- `betty.market.depth`: `title` ("Market depth"), `jobPostings` ("Job
  postings"), `glassdoorReviews` ("Glassdoor employer reviews"),
  `talentFlowSentiment` ("Talent flow & sentiment"), `signalQuality`
  ("Signal quality"), `dataGallery` ("Data gallery"), `sentimentWordCloud`
  ("Sentiment word cloud"), `marketOutlook` ("Market outlook run"), `rawTables` ("Raw
  tables read"), `present` ("Available"), `pending` ("Pending — no Tables
  producer"), `note` ("Depth items marked pending have a source endpoint but
  no BettyOS equivalent yet. Nothing here is estimated.").
- `betty.market.ddssDeviation`: "In Betty Next, DDSS-SEA is a static page,
  not a module. BettyOS keeps the module id; see betty-docs/port-notes-c.md."
- `betty.market.clientsPending`: "Client identity needs an account/country
  visibility decision; named-client rows are not imported."
- `betty.planning.drafts`: `title` ("Scenario drafts"), `empty` ("No drafts
  saved in this browser yet."), `save` ("Save current inputs as a draft"),
  `name` ("Draft {n}") — owed: the default draft name in
  `betty-scenario.tsx` is still a hardcoded English string behind an
  `i18n-exempt` comment until this key lands; `pending` ("Drafts are
  stored in this browser only. Server persistence needs the planning API."),
  `conflictTitle` ("Draft conflict"), `conflictNote` ("This draft was saved
  against an older snapshot."), `keepMine` ("Keep my draft"), `useLatest`
  ("Use latest data"), `delete` ("Delete draft"). Note: a `saved` key
  ("Draft saved in this browser only.") was listed here but no component
  reads it, so it is dropped from the owed list rather than added.
- `betty.planning.owners`: `pending` ("No named lever owner is supplied by
  any imported aggregate. Owner assignment needs the planning API / approval
  workflow.").
- `betty.planning.jtbdCountries`: `title` ("Jobs to be Done by country"),
  `pending` ("Per-country sections need a country-scoped M7 aggregate; the
  current aggregate is scoped to the page country only.").
- `betty.planning.missionControl`: `title` ("Mission control"),
  `programmeNote` ("Programme console: strategy, Build / Buy / Borrow /
  Rent split, per-skill targets and monthly progress."),
  `headcountNote` ("Headcount model: SWOT explorer, lever sliders,
  assumptions, outcomes. Inputs change this preview only; nothing is
  saved.").
- `betty.futureAction.seaGate`: `title` ("SEA gate — not enforced"),
  `note` ("Betty Next gates this view to feature dashboard-skills, country
  SEA, industry all. BettyOS has no per-user feature gate; this view is
  shown to every Betty viewer. Owner decision needed.").
- `betty.futureAction.approvedInputs`: `title` ("Approved planning inputs"),
  `pending` ("No approved country planning inputs are imported. Approved
  inputs need the planning API.").
- `betty.futureAction.lenses`: `label` ("Skill lens"), `all` ("All lenses"),
  `lead` ("Lead skills"), `ap27` ("Aspirational skills (AP27)"), `pipe`
  ("Logged demands (DDSS)"), `soft` ("Soft skills"), `pending` ("Lens data
  needs a future-skills aggregate producer; no producer is imported.").
- `betty.accountVision`: no longer used by this stream. The skeleton's
  keys (`description`, `loading`, `loadError`, `empty`, `sections`,
  `status`, `pendingNote`, `sourceNote`) were dropped in the 2026-11-22
  merge of `betty`; betty's own `accountVision` block (`title`, `deck`,
  `figures`, `snapshot`, `levers`, `scarcity`, `coverage`, `graduates`)
  from #160 is in `en.json` and read by betty's component. Nothing in
  this stream reads the dropped keys.

## Verification

- Touched files, vitest (2026-11-21, after the drafts-hook fix + prettier
  reformat): **13 files, 112/112 passed** — `market.test.ts`,
  `planning.test.ts`, `future-action.test.ts`, `account-vision.test.ts`,
  `betty-market.test.tsx`, `betty-market-views.test.tsx`,
  `betty-planning.test.tsx`, `betty-planning-views.test.tsx`,
  `betty-future-action.test.tsx`, `betty-future-action-views.test.tsx`,
  `betty-account-vision.test.tsx`, `use-betty-account-vision.test.tsx`,
  `use-betty-market.test.tsx`.
- Full Betty suite (`src/components/betty`, `src/lib/betty`,
  `src/hooks/use-betty-*.test.*`, 2026-11-21): **48 files, 378/378 passed**.
- `eslint --max-warnings 0` on all touched files: clean (one
  `react-hooks/set-state-in-effect` finding fixed by moving the drafts load
  into a guarded lazy `useState` initializer). Prettier `--check` on all
  touched files: clean.
- `tsc --noEmit` (full frontend project): **pass, exit 0, no errors**
  (2026-11-21; two earlier attempts were killed by runtime restarts before
  producing output, the third completed).
- Figure comparison against Betty Next: NOT done for any module in this
  stream yet (needs live Tables + source Postgres figures). No module is
  claimed exact.
- Merge of `betty` (2026-11-22, head `a169c6cd`): `betty` at `ea2b15b9`
  (#160 slice 5 static pages + account-vision decks, plus CI-only #176,
  #178–#180) merged in; the Stream C account-vision skeleton, its hook
  and its lib module were dropped in favour of betty's full Account
  Vision, and the skeleton's `accountVision` keys were dropped from
  `en.json`. Verification on that head, reviewer's own machine: vitest
  Betty suite 55 files / 515 tests passed, 0 failed; `check:i18n` exit 0
  (17,508 messages); `eslint --max-warnings 0` clean on the 34 changed
  TS/TSX files; prettier clean on the 35 changed files; `tsc --noEmit`
  exit 0 scoped over the changed files (full-project `tsc` not run — it
  OOMs on this VM). The 2026-11-21 verification lines above describe the
  pre-merge head; the touched-file list there still names the dropped
  skeleton tests (`account-vision.test.ts`,
  `use-betty-account-vision.test.tsx`).
