# BettyOS port notes — Stream A: Static + Exec + Synthesis/Internal depth

Branch `feat/bettyos-port-a-static-exec`, base `betty`.
Source: `t3grp/Betty` `main` @ `65386ff79dbaa1160180f65b910a914375e5ffd4`.
BettyOS: `t3grp/agenticos-betty` `betty` @ `0d680846d9662af14f84d9c122135d6ace0d820a`
(both heads re-verified 2026-11-21; neither moved — since then this branch
merged `betty` at `ea2b15b`, see "Merge with betty #160" below; `betty` is now
`0e73674e`).
Context: `~/workspace/bettyos-gap-audit/GAP_AUDIT.md` (§1, §2, §3 rows 1, 2, 9, 15,
17, 19, §6). 0 of 21 modules exact at audit time; a direct copy is not feasible
(Betty Next imports its own Postgres/Drizzle/auth stack), so each module is
re-implemented against AgenticOS Tables aggregates, with per-module figure
comparison as the acceptance test. No figure is invented: where a figure cannot
be sourced from Tables it is marked pending, not faked.

## Merge with betty #160 (2026-11-22)

`betty` moved on after the audit and this branch merged it at `ea2b15b`
("slice 5 static pages and account-vision decks", #160, merged 2026-11-21).
betty's versions of Architecture and Insights to be tested win: the Stream A
copies are removed (`lib/betty/architecture.ts`,
`lib/betty/early-insights.ts`, `betty-insights.tsx` and its test, the static
`betty/architecture` and `betty/insights-to-be-tested` pages), and both
modules are now served by betty's components through the `[module]`
dispatch. The Stream A Exec subviews, Synthesis and Internal depth,
Executive AI data and saved-layout profile are kept — they are what this
branch still adds.
Fidelity note: betty's Insights findings are paraphrased with figures
withheld ("Figures from the early-insights data stay withheld until their
source is connected"), where this stream had transcribed the ten findings
verbatim with metric lines and hero stats. That is betty #160's design, not
this stream's; restoring the verbatim findings is an owner decision, not
part of this PR.

## Scope of this stream (Stream A)

- Architecture (static port): superseded by betty #160 — see "Merge with
  betty #160" above. The Stream A copy (`about-betty-architecture.tsx`,
  data `lib/betty/architecture.ts`) is removed; betty's version serves it.
- Insights to be tested (static editorial): superseded by betty #160 — see
  above. The Stream A copy (`early-insights-panels.tsx`, data
  `lib/betty/early-insights.ts`) is removed; betty's version serves it.
- Exec: `betty-executive.tsx` + `betty/page.tsx`; maturity + AI-first + insights
  subviews, `?tab=summary|maturity|ai-first` switch; pages
  `betty/executive-maturity`, `betty/executive-ai-first`, `betty/executive-insights`.
- Synthesis: `betty-synthesis.tsx`, `lib/betty/synthesis.ts`,
  `use-betty-synthesis.*`; release-payload fidelity vs `country-report.tsx` →
  `views/country-report-view.tsx` (`fetchReleasePayload`).
- Internal: `betty-internal.tsx`, `lib/betty/internal.ts`, `use-betty-internal.*`;
  data depth/provenance/freshness vs `fetchInternalContext` / `fetchInsights` /
  `fetchQuality` (`insight_card_stream`, `insight_cards`, `data_quality_checks` /
  `findings`, `source_files`).
- Shared with Synthesis/Internal only: `betty-aggregate-parts.tsx`.
- Knowledge stays hidden/404 — not built. Source 404s (`HIDDEN_ROUTE_SEGMENTS`);
  exact means preserve hidden.
- Chat (Ask Betty) and Settings: backend-design note only (below); not built here.

## Known divergences (documented decisions, not silent changes)

- MY is in scope in BettyOS but out of scope in Betty Next (#400). BettyOS scope
  keeps MY; the Synthesis peer table therefore lists MY beside SG/TH/ID.
- BettyOS gates on `tables:view`, not per-user entitlements — the app-map doc
  (`betty-docs/betty-dashboard-app-map.md:130`) flags that as needing owner
  consent. This stream does not change the gate.
- Live host blocker: `bettyos.t3.group` still serves the stock upstream frontend
  1.52.0. No change in `frontend/` reaches the live host until a BettyOS frontend
  image is built and shipped (`scripts/bettyos-frontend-image.sh`). Nothing in
  this PR is live until that deployment step happens.
- Betty Next has no i18n; all source strings are hard-coded English. New static
  content in this stream is transcribed verbatim from source and marked
  `i18n-exempt` with the source cited; the catalog keys it still owes are listed
  under "Registry / i18n entries required" below.

## Per-module verdicts

(Updated as work lands; "exact" only after a figure comparison against Betty Next.)

| Module                | Verdict | What's missing                                                                                                           |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------ |
| Architecture          | Closer  | Served by betty #160's version since the merge (see above); figure comparison vs Betty Next not done.                    |
| Insights to be tested | Closer  | Served by betty #160's version since the merge (see above); figure comparison vs Betty Next not done.                    |
| Exec (summary)        | Closer  | Figure comparison vs Betty Next not done; saved-layout profile still returns the default layout (no user→actor mapping). |
| Exec (maturity)       | Closer  | Figure comparison vs Betty Next not done; fed by `agg_m1_ai_reference` only.                                             |
| Exec (AI first)       | Closer  | Figure comparison vs Betty Next not done; fed by `agg_m1_ai_reference` only.                                             |
| Synthesis             | Closer  | Figure comparison vs Betty Next not done; release-payload fidelity not established field-by-field.                       |
| Internal              | Closer  | Figure comparison vs Betty Next not done; data depth/provenance not established field-by-field.                          |

## Registry / i18n entries required (follow-up, files outside this stream)

`frontend/src/lib/betty/modules.ts` (do not touch in this stream):

- Add `"architecture"` and `"insights-to-be-tested"` to `BETTY_BUILT_MODULES`
  once their pages land (both ids already exist in `BETTY_MODULE_IDS` for
  architecture; `insights-to-be-tested` needs adding to `BETTY_MODULE_IDS` too —
  it is currently absent entirely). Done — both are in `BETTY_BUILT_MODULES`
  (reconciliation + betty #160 merge) and the `[module]` dispatch serves both.
- `bettyModulePath("insights-to-be-tested")` then resolves to
  `/betty/insights-to-be-tested` (already the case for architecture).

`frontend/messages/en.json` (do not touch in this stream) — keys the new screens
read through `useTranslations("betty")`; until they exist the components render
their source-transcribed copy with `i18n-exempt` markers:

- `betty.architecture.*`: hero, challenges, joined views, problem, built steps,
  footer (transcribed from `about-betty-architecture-data.ts`).
- `betty.insightsToBeTested.*`: eyebrow, title, lede, meta, stats, findings,
  open questions, usage, footer (transcribed from
  `lib/betty/early-insights.ts` in the Stream A copy; that file is removed —
  betty #160 now serves this module, see above).
- `betty.executive.tabs.*`: `summary`, `maturity`, `aiFirst`; `maturity.*`,
  `aiFirst.*` panels, filters and states (from `executive-ai-maturity.tsx` /
  `executive-ai-first.tsx`).
- `betty.synthesis.chapters.*` and `betty.synthesis.packViews.*` (chapter nav /
  pack views, from `country-report-view.tsx`).
- `betty.internal.questions.*` (agent answers, from `buildAgentQuestions`).

`frontend/src/app/[locale]/(dashboard)/betty/[module]/page.tsx` (do not touch in
this stream): no change needed — the new concrete routes
(`betty/executive-*`) win over the `[module]` dynamic route in Next.js, and the
dispatch now serves `architecture`, `insights-to-be-tested` and
`account-vision` (betty #160 merge). The static `betty/architecture` and
`betty/insights-to-be-tested` routes from this stream were removed in that
merge, so nothing shadows `[module]`.

## Chat (Ask Betty) and Settings — backend-design note (design only, no code)

Source: Ask Betty is a full product, not a page — 12 API routes
(`app/api/ask-betty/`: sessions, config, model, feedback, attachment,
blocks/refresh, motion, scenario-brief, seed-context, plus the streaming turn
route, 615 lines, `runAskBettyTurn` pipeline), page context + seed prompts +
grounding guardrails (`ask-betty-page-context.ts`, `ask-betty-planner.ts`,
`ask-betty-evidence.ts`, `grounding-guardrail.ts`, `ask-betty-outage.ts`), chat
persistence (`chat-sessions.ts`, `src/applications/chat-sessions/`), a floating
launcher on every module page, and an admin feedback surface. Settings is an
11-tab surface (`views/settings-tabs.ts`: general, data-sources, knowledge-base,
invitations, missing-data, data-discrepancies, backups, bee-runs,
ask-betty-feedback, component-comments, ai-usage), most tabs admin-only, backed
by 15 admin API routes plus file upload (`POST /api/upload` → secure
time-limited download links), a data-sources catalogue
(`GET /api/dashboard/data-sources`), BEE runs (`GET /api/admin/bee-runs`) and
knowledge-base management.

Design for BettyOS (not built in this run — both need backends that do not
exist): Ask Betty should be built as an AgenticOS agent (versioned agent spec
with the Betty grounding guardrails as its system prompt: answers only from
Tables-backed evidence, per-country scope from the page context, refusal
wording from the outage module) with streaming turns over the existing agent-run
infrastructure, sessions persisted as agent conversations (person-bound, so the
earlier parity doc's exclusion stands until an owner decision on conversation
visibility), the floating launcher as a Betty shell control, and the admin
feedback surface as an admin-only page. Settings should be split: the
non-admin file-drop (general tab) as a Tables-backed upload flow, and the
admin tabs (invitations/grants, backups, bee-runs, ai-usage,
component-comments) as backend admin APIs in agenticos-betty gated on the
backend `betty:view` / admin roles — which first needs the §5.4 access decision
(per-user entitlements vs "every viewer sees what the page owner can see") and
the `tables:view` vs `betty:view` gate mismatch fixed. Neither surface should be
attempted as a UI-only port: without the streaming pipeline / session store
(chat) and without the admin APIs (settings), a ported UI would be a dead
surface that implies capabilities the deployment does not have.

## Verification

- `bunx vitest run` on the touched files under `frontend/`; `tsc` typecheck.
- No module is claimed exact until its figure comparison against Betty Next is
  done; per-module verdicts above are the record.
