# Betty Phase 3 — integration plan for remaining modules

Refs #387 (checklist), #412 (`phase3-integration`). Plan only: no code in
this PR, nothing pushed to `phase3-integration` while its CI agent is
active. Synthetic only, default-off, no merge/deploy without approval.

## Verified starting point (2026-12-18)

- #412 is an open draft, head `phase3-integration`, base `betty`. It
  includes #388–#395, #397–#399, #408 verbatim under
  `backend/app/betty_phase3/`, backend `/api/v1/betty/phase3`
  (`betty:view`, default-off `BETTY_PHASE3_SYNTHETIC_ENABLED=1`),
  frontend `/apps/betty/phase3` (also `/betty/phase3`), tabs: spine,
  reconciliations, affordability, routing, briefs, signOff, agents.
- Wiring pattern in #412: lazy per-endpoint import in
  `backend/app/services/betty_phase3.py` (`MODULES` slug → module + PR,
  503 naming a missing module), request schemas in
  `backend/app/schemas/betty_phase3.py`, routes in
  `backend/app/api/routes/v1/betty_phase3.py`, `Phase3Envelope` answers,
  caller rows never echoed/logged, payroll/compensation columns refused,
  nothing persisted, sign-off preview-only.
- Frontend data today is a labelled synthetic fixture
  (`frontend/src/lib/betty/phase3.ts`, `fetchBettyPhase3`), not yet the
  backend envelope. Decide one data path before wave 3b (below).
- Remaining modules, each an open draft PR adding exactly one module +
  one doc, no wiring: #396, #400–#407, #409–#411 (12 modules).

## Stacking sequence (after #412 CI agent finishes)

Re-verify #412 head/mergeable first; its head was moving and
`mergeable=false` during CI work. Then stack on updated
`phase3-integration` (rebase this prep branch's plan onto it, or fold
the plan into that branch and close the prep PR). Land in three waves,
one draft PR per wave (or per module if review prefers), each wave
green before the next starts:

1. **Wave 3b — trust/ingest gates:** #407 → #410 → #396 → #402 → #401.
   Security/connector contract first, then deployment, then
   reconciliation/testing rules, then scheduled refresh.
2. **Wave 3c — operations:** #400 → #409 → #404 → #405 → #411.
   Pilot review and quarterly views consume 3b outputs; care hooks,
   agent tuning and learning loop consume those.
3. **Wave 3d — scale/handover:** #403 → #406 last. Scale-out needs the
   pilot gates proven; UAT/handover exit gate depends on every prior
   module, so it closes the stack.

Within a wave, cherry-pick each module PR's two files verbatim (module
+ its `betty-docs/phase3/*.md`); edit only for lint/type fixes, noted
in the PR. Included module PRs are then closed with a link to the wave
PR (same supersede-or-land-first choice as #412 — pick one, apply
uniformly).

## Shared wiring recipe (every module)

1. Register slug in `MODULES` (`services/betty_phase3.py`); extend
   `status()` so `/status` lists all 24 modules with merged/missing.
2. Schema(s) in `schemas/betty_phase3.py` extending `_SyntheticInput`;
   bounded row counts/sizes like existing requests.
3. Service function(s): `_require_enabled()`, `_load(slug)`,
   `_refuse_forbidden_columns(...)`, `_call(...)`, `_envelope(...)`.
   Summaries/counts/reasons/hashes only — never echo caller rows.
4. Routes: `GET /<slug>/synthetic` (deterministic fixture/self-check
   summary) and, where the module evaluates caller input,
   `POST /<slug>` or `POST /<slug>/preview-*`. No persistence, no
   commit path; owner decisions stay preview-only.
5. Tests in `backend/tests/betty/test_betty_phase3_routes.py`:
   default-off refusal, synthetic happy path, forbidden-column refusal,
   one planted-defect case per gate.
6. Frontend: extend `Phase3Data` types + fixture (or backend client,
   see decision below), add tab/panel in `betty-phase3.tsx`, strings in
   `frontend/messages/en.json` under `betty.phase3`, extend
   `phase3.test.ts` / `betty-phase3.test.tsx`. Panels are read-only;
   any action button stays disabled/preview with owner-sign-off copy.
7. Update `betty-docs/phase3/phase3-integration.md` module list.

**Frontend data-path decision (make once, before 3b):** either (a)
keep extending the labelled TS fixture and treat backend synthetic
endpoints as the contract proof, or (b) replace `fetchBettyPhase3`
body with calls to `/api/v1/betty/phase3/*` synthetic endpoints and
delete duplicated TS logic. (b) is recommended before adding 12 more
panels, but it changes #412 behaviour (default-off API ⇒ page must
render a disabled/empty state, not error) — needs explicit approval
and a signed-in check with the flag off and on.

## Per-module wiring

### Wave 3b — trust/ingest gates

- **#407 connectors security pack** (`phase3_connectors_security_pack`):
  entry points `ROUTES`, `validate(route_name, rows)`,
  `effective_transport(route, connector_approved)`, `self_check()`.
  Routes: `GET /connectors/synthetic`, `POST /connectors/validate`
  (route name + rows; answer counts/reasons only, secrets refused).
  Panel: "Connectors" — route registry table, transport per route
  (file extract until connector approved), validation summary.
  Deps: none new; contract that #396/#402 must not weaken.
- **#410 security review** (`phase3_security_review`): `review(records,
  today, affordability_loaded)`, `gate(findings, accepted_risk)`,
  `self_check()` over SEC-01..SEC-10. Routes:
  `GET /security-review/synthetic` (clean + planted summaries),
  `POST /security-review` (records → findings summary + gate verdict;
  finding details must not echo secret-like values). Panel:
  "Security" — control list, severity counts, gate state, sign-off
  owner roles. Deps: affordability module already in #412.
- **#396 deployment AWS** (`phase3_deployment_aws`): `landing_key`,
  `output_key`, `validate_extract`, `spine_record`,
  `scan_for_secrets`, `iam_checklist_gaps`, `ReleaseGates`,
  `DecisionLog`. Routes: `GET /deployment/synthetic`,
  `POST /deployment/validate-extract` (filename + rows → load-report
  summary), `POST /deployment/release-gates/preview`. Panel:
  "Deployment" — landing/output key scheme, stale-extract and IAM
  checklist gaps, release-gate state. No cloud calls, ever, in this
  layer. Deps: #407 contract, #410 gate; real AWS stays blocked on
  Accenture confirmation.
- **#402 reconciliation, testing & rules**
  (`phase3_reconciliation_testing_rules`): `validate_extract`,
  `reconcile`, `three_reconciliations`, `RULES`/`rule_*`,
  `rule_cases(rp)`, `_self_checks()`. Routes:
  `GET /rules/synthetic`, `POST /rules/evaluate` (rule inputs →
  pass/fail + reasons), extend existing `/reconciliations` only if
  shapes match — otherwise keep separate to avoid breaking #412
  clients. Panel: extend "Reconciliations" tab with rule results, or
  new "Rules" tab. Deps: spine/affordability in #412; thresholds
  (unmatched 5%, variance 10%) are workshop-pending config, label as
  such in UI.
- **#401 scheduled refresh, analytical store**
  (`phase3_scheduled_refresh_analytical`): `Job`, `Ledger`,
  `synthetic_rows()`. Routes: `GET /refresh/synthetic` (run the
  synthetic job in-memory, return partition/ledger summary),
  `POST /refresh/preview` (rows → would-be partition status:
  SUCCEEDED/REJECTED/QUARANTINED_PARTIAL/BLOCKED). No scheduler, no
  writes. Panel: "Refresh" — last synthetic run, partition versions,
  ledger tail. Deps: #396 extract validation, #402 gates.

### Wave 3c — operations

- **#400 pilot support & RP review**
  (`phase3_pilot_support_rp_review`): `ReviewCycle`, `validate_lines`,
  `draft_brief`, `return_for_rework`, `sign_off`,
  `synthetic_extracts(rp)`. Routes: `GET /pilot-review/synthetic`
  (SAP + Oracle cycles), `POST /pilot-review/preview-decision`
  (sign-off/return preview, discarded — same rule as #412 sign-off).
  Panel: "Pilot review" — cycle state, exception queue, draft brief
  with provenance per figure. Deps: #402 validation, #395/#399 briefs
  in #412.
- **#409 quarterly 5B execution views**
  (`phase3_quarterly_5b_execution_views`): `ViewConfig`, `View`,
  `quarter_of`, `synthetic()`. Routes:
  `GET /quarterly-5b/synthetic`, `POST /quarterly-5b` (ambition/ATP/
  role/booked lines → read-only view). Panel: "Quarterly 5B" —
  channel mix by quarter vs plan. Deps: #391 talent planning 5B in
  #412, #401 snapshot. **Conflict:** `CHANNELS` here ends in `bridge`,
  #402 `rule_5b_split` defaults end in `boost` — canonical 5B labels
  are a workshop decision; keep both labelled config, do not silently
  unify.
- **#404 care & maintenance hooks**
  (`phase3_care_maintenance_hooks`): `CycleSnapshot`, `evaluate`,
  `cycle_decision`, `care_metrics`, `quarterly_due`, `self_check()`
  (CARE-01..CARE-10). Routes: `GET /care/synthetic`,
  `POST /care/evaluate` (snapshot → alerts + cycle decision). Panel:
  "Care" — hook list, alert severities, owner/deputy routing. Hooks
  alert/block only, never auto-fix. Deps: #401 refresh state, #402
  quarantine metrics.
- **#405 agent tuning** (`phase3_agent_tuning`): `AgentBundle`,
  `SCENARIOS`, `score`, `regressions`, `TuningRegistry`, `bundle`.
  Routes: `GET /agent-tuning/synthetic` (eval scores per agent),
  `POST /agent-tuning/preview-promotion` (candidate vs production
  scores → gate verdict, nothing promoted). Panel: extend "Agents"
  tab with bundle versions, scenario scores, regression flags. Deps:
  orchestrator/agents in #412; promotion stays owner-approved outside
  this API.
- **#411 learning loop** (`phase3_learning_loop`): `Outcome`,
  `classify`, `Proposal`, `MetricSnapshot`, `LearningLoop`,
  `_self_checks()`. Routes: `GET /learning-loop/synthetic`,
  `POST /learning-loop/preview-proposal` (forecast-vs-actual →
  attribution + typed proposal, approval preview only). Panel:
  "Learning" — scoring, attributions, proposal queue by owner role.
  Deps: #409 actuals, #402 rules, #405 agent proposals.

### Wave 3d — scale/handover

- **#403 scale-out plan** (`phase3_scale_out_plan`): `RpOnboarding`,
  `wave_plan`, `readiness`, `cross_rp_view_allowed`, `synthetic()`.
  Routes: `GET /scale-out/synthetic`, `POST /scale-out/readiness`
  (RP states → wave plan + gate gaps). Panel: "Scale-out" — waves,
  per-RP state, threshold gaps; cross-RP view role-gated in copy and
  API. Deps: #400 pilot proven, #407/#410 per-RP gates; thresholds
  workshop-pending config.
- **#406 production UAT & handover**
  (`phase3_production_uat_handover`): `UAT_CASES` (UAT-01..09),
  `reconcile`, `handover_status`, `entry_status`, `exit_gate`,
  `synthetic_pass()`. Routes: `GET /uat/synthetic`,
  `POST /uat/exit-gate/preview` (case evidence flags + security gate
  → verdict; PASS needs evidence or signed accepted risk). Panel:
  "UAT & handover" — entry criteria, case list, handover pack,
  exit-gate state. Deps: everything above; land last.

## Conflict risks

- **Single-file hotspots:** `services/betty_phase3.py`,
  `schemas/betty_phase3.py`, `routes/v1/betty_phase3.py`,
  `lib/betty/phase3.ts`, `betty-phase3.tsx`, `messages/en.json`.
  Waves must stack serially on `phase3-integration`, not branch in
  parallel from `betty`, or every wave conflicts in the same files.
- **Name collisions across modules** (harmless while modules stay
  separate namespaces; the adapter must always qualify):
  `validate_extract` (#396/#402), `row_hash` (#396/#402/#407),
  `reconcile` (#402/#406), `LoadReport` (#396/#402),
  `AmbitionLine`/`AtpLine` (#400/#409), `FORBIDDEN_*` variants
  (#396/#400/#402/#407/#410 — adapter keeps its own superset list).
- **Vocabulary drift:** pilot RPs as `rp_sap`/`rp_oracle` (#396) vs
  `SAP`/`Oracle` (#400/#402/#407/#410); 5B fifth channel `bridge`
  (#409) vs `boost` (#402). Normalise only in the adapter/UI labels,
  flag for workshop; do not rewrite module internals during stacking.
- **#412 CI churn:** CI/lint fixes on `phase3-integration` (ci.yml,
  codespell, knip, en.json formatting) will conflict with any branch
  cut before they land — hence stacking only after the CI agent
  finishes, then rebasing each wave.
- **Thresholds are placeholders** (stale 35d, quarantine/variance/
  materiality %, scale-out gates): keep as config, label
  "workshop to confirm" wherever surfaced.

## Acceptance checks (each wave)

1. Module + doc files byte-identical to their draft PRs except noted
   lint/type fixes; `git diff` against the module PR head proves it.
2. Default-off: flag unset ⇒ every new route refuses; flag `=1` ⇒
   synthetic endpoints answer deterministically; `betty:view` enforced.
3. Forbidden payroll/compensation/person columns refused; caller rows
   absent from responses and logs; secret-like values never echoed.
4. Backend tests for new routes pass; module `self_check`/
   `_self_checks` summaries asserted where exposed.
5. Frontend typecheck/lint/tests pass; new tabs render from `?tab=`,
   synthetic labelling visible, no enabled commit/sign-off action.
6. Ruff/ESLint/Prettier/tsc/codespell/knip clean; CI dispatched and
   green on the wave branch (manual-dispatch CI — confirm dispatch
   permission first).
7. Signed-in check of `/apps/betty/phase3` (flag off and on) before
   calling any panel live; health/API evidence alone is not enough.
8. No real data, extracts, AWS/Bedrock calls, persistence, merge,
   Ready, force-push or deploy without explicit approval; workshop
   decisions (join key, 5B labels, thresholds, extract classification)
   remain open blockers for anything beyond synthetic.
