# Betty Phase 3 — Channel Routing & Reskilling

Status: draft spec, synthetic data only. Safe for a public repo: fictional
accounts/skills/roles, pseudonymised person refs, role titles not people.

## Purpose
For each open role on the talent spine, recommend a fulfilment channel —
reskill/build before buy — with an auditable rationale, ageing/escalation
handling, and owner sign-off before any commitment.

## Inputs
- Open roles (myScheduling extract): `role_id, account_id, rp, skill_id,
  level, location, channel, open_date, ageing_days, status, extract_date`;
  status in {open, filled, cancelled}; no person names.
- Spine context: ambition/ATP lines joined on `account_id + rp + skill_id`
  (Option A) with `spine_line_id` cross-reference (Option B); affordability
  headroom per `rp × month`; booked reinventors as pseudonymised
  `person_ref` + `source_channel` + `start_date`.
- Reskilling supply (synthetic in harness): skill-adjacency table
  (`from_skill_id → to_skill_id, ramp_weeks, confidence`), bench counts by
  skill/level/location — aggregate counts only, no individual records.
- Cadence: monthly for MVP; daily routing in February needs a daily
  myScheduling extract or the optional connector (workshop decision).

## Routing logic (deterministic first, model drafts rationale only)
Ordered checks per role; first passing channel wins, all checks logged:
1. Reskill/build: adjacent-skill bench available and `ramp_weeks` fits the
   role start window → channel `reskill`. (Reskilling-before-buy rule.)
2. Internal move: exact-skill bench available in location/level band →
   `internal`.
3. Contractor: short duration / spike demand and contractor rules pass →
   `contractor`.
4. External hire (buy): affordability headroom exists and RP owner sign-off
   recorded → `external_hire`.
5. Otherwise: `unrouted` exception with blocking reason and owner.
Ageing escalation: thresholds (e.g. 30/60/90 days) raise priority and notify
the role owner role; ageing never auto-approves a channel.

## Outputs
Per role: recommended channel, rationale (checks passed/failed, bench/ramp
figures, affordability headroom), ageing band, owner, next action, due date.
Aggregate: channel mix by `rp × skill_id × month`, reskill-before-buy
compliance %, unrouted count with reasons, ageing histogram. Every figure
carries source system, extract date, owner.

## Guardrails
Recommendation ≠ commitment: RPs sign off buy, engine leads sign off build,
TSC/Finance sign off affordability. No autonomous hire/budget commits.
Payroll/comp excluded; no person names anywhere in routing output.

## Validation / exceptions
Duplicate `role_id`, negative ageing, unknown account/skill, or stale
extract → quarantine with exception report (received/accepted/quarantined,
unmatched join %). Roles joining to no ambition/ATP line are flagged, not
silently routed.

## Acceptance evidence
Synthetic harness with planted cases (reskillable, bench-exact,
contractor-only, unaffordable hire, unrouted, aged role): expected channel
per case, rationale trace, sign-off log entry. Daily-cadence decision and
extract/connector commitment recorded before February scope starts.

## Scaffold
`../scaffold/phase3-channel-routing-reskilling.py` — synthetic roles, bench,
skill adjacency, ordered routing checks, ageing bands, aggregate mix.
Standard library only.

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_channel_routing_reskilling.py` as real pure-Python
(standard library only, synthetic data only, no cloud/network calls):
Validated open roles, ordered deterministic routing (reskill-before-buy -> internal -> contractor -> external hire with headroom -> unrouted) with full rationale trace of passed/failed checks, confidence/ramp gates, ageing bands + escalation priority (never auto-approves), bench/headroom allocation across batch (no double-fill), duplicate/unknown quarantine + unjoined flagging, aggregate mix by rp/skill/month, compliance %, ageing histogram, next action/due/sign-off owner per role.

Agents draft; named owners sign off. No autonomous headcount/budget/hire
commitments. No client/private data, secrets, or personal names.

Verification: `python3 backend/app/betty_phase3/phase3_channel_routing_reskilling.py` run locally in
scratch (not in a repo clone) — exit 0, self-check assertions pass,
prints `OK`. No CI/tests run (per instructions); no deploy.

### Checklist
- [x] Synthetic planted cases: reskillable, bench-exact, contractor-only, unaffordable/unrouted, aged/escalated, external-hire-with-headroom
- [x] Rationale trace + aggregate mix/compliance/ageing histogram
- [x] Bench allocation prevents double-fill
- [x] Daily-cadence extract/connector decision before February scope (workshop)
- [ ] Owner sign-offs on real roles
