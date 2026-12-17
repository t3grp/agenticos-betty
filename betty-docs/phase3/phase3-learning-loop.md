# Betty Phase 3 — Learning Loop

Status: Draft for January workshop decision. Synthetic data only; safe for a
public repository. No client extracts, person names, payroll, or compensation
data in this spec, its scaffold, or its examples.

Source prep: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026).
Pilot: SAP and Oracle RPs. MVP gate Fri 29 Jan 2027.

## 1. Purpose

Close the loop between what the spine predicted/committed and what actually
happened, so each monthly cycle improves the next: forecast accuracy,
join/mapping quality, rule effectiveness, and agent brief quality are measured
from recorded outcomes — not asserted. The loop proposes changes; named
owners approve them. Nothing self-modifies in production.

## 2. Scope

In scope (MVP):
- Outcome capture per cycle: actuals vs ambition/ATP/affordability forecasts.
- Decision-outcome review: did signed-off decisions land (roles filled,
  FTE realised, revenue realised)?
- Mapping/rule improvement proposals from exception history.
- Agent brief quality scoring (see `phase3-agent-tuning.md` for tuning).

Out of scope:
- Autonomous rule, mapping, prompt, or threshold changes.
- Person-level performance tracking; person refs stay pseudonymised.
- Payroll/compensation analysis of any kind.

## 3. Inputs

- Prior cycle spine snapshot + decision log (from pilot RP review).
- Current cycle extracts (same five extracts as prep §4).
- Exception history: unmatched account/skill rows, quarantine reasons.
- Rule registry from the rules sprint (prep §6): `rule_id, description,
  input fields, logic, example lines, owner, accepted Y/N, date`.

## 4. Loop stages

1. **Compare** — for each RP × skill × month: forecast FTE (ambition, ATP)
   vs realised FTE (filled roles, booked matches); forecast revenue vs
   actual revenue. Compute signed error and absolute % error.
2. **Attribute** — classify each material miss: demand change, supply
   shortfall, mapping/join error, stale extract, rule misfire, external.
   Attribution is agent-drafted, owner-confirmed.
3. **Propose** — generate improvement proposals, each typed and owned:
   - `mapping`: new canonical account/skill alias (TP&O owner).
   - `rule`: threshold/logic change to a registered rule (rule owner).
   - `extract`: validation or cadence fix (extract owner).
   - `agent`: brief/tuning change (see agent-tuning spec).
4. **Approve** — proposals enter the same sign-off discipline as commitments:
   owner accepts/rejects with rationale; rejected proposals stay on record.
5. **Apply & version** — accepted mapping/rule changes are versioned in the
   spine with effective cycle; prior cycles remain reproducible under the
   version they ran with.
6. **Verify** — next cycle reports whether the change reduced the targeted
   error/exception rate; ineffective changes are flagged for rollback.

## 5. Metrics (per RP, per cycle)

| Metric | Definition | Target direction |
|---|---|---|
| Forecast MAPE | mean abs % error, ATP FTE vs realised | down |
| Unmatched join % | unmatched FTE / total FTE | down, <5% gate |
| Exception recurrence | exceptions repeating prior-cycle cause | down |
| Decision hit rate | signed decisions realised by due cycle | up |
| Brief correction rate | owner amendments per brief section | down |
| Proposal yield | accepted proposals that verified effective | up |

Metrics carry provenance (source extract, cycle, owner) like every figure.

## 6. Data model

- `Outcome(spine_ref, cycle, forecast, actual, signed_error, attribution)`
- `Proposal(proposal_id, kind, target_ref, change, evidence, owner_role,
  state, rationale, effective_cycle, verified_effect)`
- `MetricSnapshot(rp, cycle, metric, value, source, owner_role)`
- Append-only; corrections are new rows superseding old ones, never edits.

## 7. Guardrails

- No proposal auto-applies; owner sign-off required, logged as a decision.
- Small-sample caution: pilot has two RPs — report counts alongside rates,
  never extrapolate to scale-out claims.
- Synthetic harness first: any rule/mapping change must pass the synthetic
  reconciliation tests before it touches a real cycle.
- Placeholder-affordability cycles are excluded from affordability learning
  (flagged, not learned from).

## 8. Acceptance criteria (MVP gate evidence)

- Two synthetic cycles run: cycle 2 outcomes scored against cycle 1
  forecasts, with planted misses correctly attributed by category.
- At least one mapping and one rule proposal generated from exception
  history, approved/rejected with rationale, versioned with effective cycle.
- Verification step reports effect (or non-effect) in the following cycle.
- No state change occurs without a corresponding decision-log entry.

## 9. Open workshop decisions

Metric thresholds and gate values; attribution taxonomy sign-off; who owns
mapping vs rule vs agent proposals; retention of outcome history; whether
learning-loop review joins the RP review meeting or runs separately.

## 10. Scaffold

`../scaffold/phase3-learning-loop.py` — stdlib-only synthetic demo: two
cycles, forecast-vs-actual scoring, attribution, typed proposals with
owner approval, and next-cycle verification. Run:
`python3 phase3-learning-loop.py`

## Implementation status (synthetic module)

Implemented `backend/app/betty_phase3/phase3_learning_loop.py` as deterministic pure-Python
(stdlib only): MAPE scoring with placeholder exclusion + counts, deterministic attribution, typed/deduped mapping+rule+extract proposals, owner decide with rationale/effective cycle, versioned apply, verify effective/not-effective, spec metrics with counts. Synthetic data only; agents draft, named owners
(role titles in public code) sign off; no autonomous commits.

Verification: `python3 phase3_learning_loop.py` run locally in scratch — exit 0, self-checks
in `__main__` passed. No CI run. Workshop/open decisions above remain open;
real-extract/MVP-gate evidence is not claimed.

### Checklist
- [x] Two synthetic cycles: outcomes scored vs forecasts, planted misses attributed
- [x] Mapping and rule proposals generated, approved/rejected with rationale, versioned with effective cycle
- [x] Verification reports effect and non-effect in following cycle
- [x] No state change without a decision-log entry
- [ ] Workshop decisions in §9 confirmed
- [ ] Real pilot extracts / MVP gate evidence (29 Jan 2027)
