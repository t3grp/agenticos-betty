# Betty Phase 3 — Care & Maintenance Hooks

Status: draft spec. Public-repo safe: synthetic examples only, no client data, no secrets, no real person names.

## Purpose
Post-MVP care model: automated hooks that detect stale, broken, or drifting spine data before owners see a wrong brief, plus the human routines around them. Starts at MVP gate Fri 29 Jan 2027; Feb adds Channel Routing daily cadence if approved.

## Hooks (automated checks)
| ID | Hook | Trigger | Action |
|---|---|---|---|
| CARE-01 | Freshness | Extract age >35d (monthly) / >2d (daily route) | Alert owner role; brief banner "stale" |
| CARE-02 | Load integrity | Rejected file or quarantine rate above threshold | Exception report; block cycle close |
| CARE-03 | Join health | Unmatched account/skill % rises vs prior cycle | Mapping-table review task for TP&O role |
| CARE-04 | Reconciliation drift | Variance % beyond agreed threshold (3 reconciliations) | Hold brief; exception list to owner roles |
| CARE-05 | Provenance completeness | Any figure missing source/extract_date/owner | Block publish of brief |
| CARE-06 | Sign-off ageing | Draft commitment unsigned beyond review SLA | Reminder to owner + deputy |
| CARE-07 | Affordability placeholder | Revenue extract missing | Placeholder flag in every brief until loaded |
| CARE-08 | Access/secret hygiene | Quarterly review due; secret rotation due | Task to admin role; vault reference check |
| CARE-09 | Taxonomy/mapping change | New skill/account variant unmatched | Version mapping table; re-run join health |
| CARE-10 | Agent output sanity | Negative FTE, probability outside 0–1, ageing <0 in output | Quarantine output; incident note |

Hooks notify and block; they never auto-commit headcount/budget/hires and never auto-fix mapping or figures — owners decide, decision log records it.

## Routines
- Monthly cycle: extract landing → validation/exception triage → reconciliations → agent drafts → owner sign-off → brief publish → retrospective note.
- Weekly (Feb daily route): Channel Routing exception review.
- Quarterly: access review, mapping-table audit, security findings retest, retention/deletion sweep.
- Incident: severity by impact on published brief; correct via new cycle/snapshot, never silent edit; rollback to prior spine snapshot if needed (UAT-08).

## Care metrics
Cycle on-time %, quarantine %, unmatched join %, reconciliation variance %, sign-off SLA adherence, stale-brief incidents (target zero), hook false-positive rate.

## Acceptance
- [x] Scaffold hooks fire correctly on synthetic stale/drift/placeholder scenarios and stay quiet on clean cycle.
- [x] Alert routes tested to owner roles (no personal data in alerts).
- [ ] Runbook + escalation by role in handover pack; deputy cover confirmed.

## Open decisions
Thresholds (quarantine %, variance %, SLA hours); alert channel; care staffing/rota and commercial model; retention period.

## Scaffold
`scaffold/phase3-care-maintenance-hooks.py` — hook registry + synthetic cycle evaluator; emits alerts JSON.

## Implementation status (synthetic, draft PR)

Implemented `backend/app/betty_phase3/phase3_care_maintenance_hooks.py` (stdlib only):
CARE-01..CARE-10 evaluation (freshness monthly/daily, load integrity, join health,
reconciliation drift, provenance, sign-off ageing with deputy routing, affordability
placeholder, access/secret hygiene, taxonomy variants, output sanity), snapshot/threshold
validation, alert routing by owner role, a cycle decision that blocks publish/close on any
block alert with `auto_commit`/`auto_fix` always False, care metrics, and a quarterly-due
helper. Alert-route tick above is synthetic routing only, not live delivery.

Verification (local, synthetic only; no CI): `python3 phase3_care_maintenance_hooks.py`
exit 0 — clean cycle zero alerts and publish allowed; stale/drift/placeholder scenario fires
all CARE-01..CARE-10 and blocks publish; daily (2d) and monthly (35d) freshness boundaries
and invalid-snapshot rejection pass. Unticked above: runbook/deputy confirmation is human.
