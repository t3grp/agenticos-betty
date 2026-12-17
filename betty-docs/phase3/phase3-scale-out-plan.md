# Betty Phase 3 — Scale-out Plan (Beyond Pilot RPs)

Status: implemented synthetic module + draft spec; workshop decisions below remain open. Public-repo safe: synthetic data only.
Source: prep (pilot = two RPs; join-key Option A now, surrogate IDs from day
one, Option C only if canonical alignment is proven).

## Purpose
Add RPs, accounts, and skills in controlled waves without re-platforming:
each wave must prove extract quality, join quality, sign-off operation, and
view accuracy before the next wave starts — with a rollback that never
touches already-signed-off cycles.

## Scope / non-goals
- In: wave planning, per-RP onboarding checklist/gates, mapping-table
  governance, capacity/perf guardrails, exit criteria, rollback.
- Out: org design, vendor selection, pricing, migration of source systems.

## Wave model
- Wave 0 (pilot): 2 RPs, monthly cadence, Option A keys + surrogate IDs.
- Wave n: add RPs in batches sized by mapping-table readiness, not by
  calendar pressure; a wave starts only when prior wave exit gates pass.
- Per-RP state: `NOT_STARTED → MAPPING → EXTRACT_TRIAL → PARALLEL_RUN →
  LIVE → (SUSPENDED)`. State transitions are gated (below), never date-only.

## Onboarding gates (per RP)
1. **Mapping**: canonical account + skill mapping tables cover ≥ 98% of
   trial-extract FTE (config); mapping owner named; tables versioned.
2. **Extract trial**: 2 consecutive cycles land on schedule, pass validation
   (prep §5), quarantine rate < 2% of rows (config), provenance complete.
3. **Join quality**: unmatched join % < 2% FTE-weighted on all three prep
   reconciliations; exception queue has owners and SLA.
4. **Parallel run**: one full cycle where views/briefs are produced but
   labelled non-official; totals reconciled against RP's own numbers,
   variance explained in writing.
5. **Sign-off readiness**: required roles + deputies registered; one mock
   sign-off completed end-to-end (synthetic lines acceptable).
6. **Go-live**: named RP owner accepts in decision log; `official` flag
   enabled for that RP only from the next cycle (no retroactive official).

## Cross-cutting rules
1. Join-key evolution: keep Option A composite + surrogate IDs at every wave;
   adopt canonical IDs (Option C) per-RP only with proven alignment on trial
   extracts, recorded as a mapping version — never a flag-day switch.
2. Taxonomy changes are versioned mapping releases with effective cycle;
   historical cycles keep the mapping version they were signed off under.
3. Capacity guardrails (config, reviewed per wave): rows/cycle, refresh
   duration, view latency; breaching a guardrail pauses new-wave starts,
   not live RPs.
4. Permissions: RP-scoped access by default; cross-RP views aggregate-only
   unless a role is explicitly granted; pseudonymised person refs never
   leave the spine.
5. Rollback: suspend an RP (state → SUSPENDED) stops new official cycles;
   signed-off snapshots and decision log remain readable; re-entry re-runs
   gates 2–5. Rollback never deletes data.
6. Daily cadence (channel routing) scales separately from monthly planning:
   an RP can be LIVE monthly while daily is still EXTRACT_TRIAL.

## Outputs
- `wave_plan(rps)` → ordered waves with blocking gates per RP.
- `gate_report(rp, metrics)` → pass/fail per gate with evidence values.
- `readiness()` → all RPs by state, blockers, owners, next gate.

## Acceptance criteria
- RP failing any gate cannot transition to LIVE (test per gate).
- Wave with a blocked RP still allows other RPs to proceed (no global lock).
- Suspended RP: no new official cycle; prior signed-off cycle still readable.
- Mapping version change does not alter a prior cycle's gate report.
- Synthetic end-to-end: pilot RPs pass, one synthetic RP fails join quality
  and is held at EXTRACT_TRIAL with named blocker.

## Workshop decisions
- [ ] Wave batch size and RP order after pilot
- [ ] Gate thresholds (mapping coverage, quarantine %, unmatched %)
- [ ] Mapping-table owners per RP + release cadence
- [ ] Capacity guardrails and who can pause a wave

## Implementation status

Module: `backend/app/betty_phase3/phase3_scale_out_plan.py` (pure Python, stdlib only, synthetic
data only; no client/private data, secrets, or personal names). Agents draft;
named owners sign off -- no autonomous commits. Channel/threshold/taxonomy
values remain configuration pending the workshop decisions above, which are
intentionally left unticked.

- [x] Six onboarding gates with evidence values; any failing gate blocks LIVE (asserted per gate in __main__)
- [x] Wave planning by readiness (blocked RP does not lock others), capacity guardrails pause new wave starts only
- [x] Suspend/re-entry (gates 2-5), no retroactive official flag, signed-off cycles readable while suspended
- [x] Versioned mapping releases with frozen per-cycle gate reports; daily cadence state separate from monthly; cross-RP aggregate-only default
- [x] Verification: `python3 backend/app/betty_phase3/phase3_scale_out_plan.py` run locally,
  synthetic self-checks in `__main__` pass (`OK`). No CI run.
- [ ] Workshop decisions above (owners/thresholds/taxonomy) -- still open.
- [ ] Real-extract / signed-in-view verification -- not done; synthetic only.
