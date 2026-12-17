# Betty Phase 3 — Production UAT & Handover

Status: draft spec. Public-repo safe: synthetic examples only, no client data, no secrets, no real person names.

## Purpose
Define exit-gate evidence for the Fri 29 Jan 2027 MVP gate and the handover pack so named role owners can run the monthly cycle without the build team. Pilot: SAP and Oracle. Extracts due Fri 8 Jan 2027.

## UAT scope
Agents/flows: Orchestrator, Talent Planning, Affordability, Market Intelligence. Spine entities and three reconciliations:
1. Revenue → official ATP submission
2. Account ambition → RP line
3. Capability/skill demand → RP line

Each reconciliation outputs matched total, unmatched total, variance %, exception list with owner role.

## Entry criteria
- [ ] Security review gate passed (no critical/high open) — see `phase3-security-review.md`.
- [ ] Synthetic harness green; real extracts landed in approved zone and validated.
- [ ] Join key decided (recommendation: A composite + B surrogate stored); mapping tables v1 published.
- [ ] Sign-off owners and deputy/review SLA named by role.

## UAT cases (minimum)
| ID | Case | Pass evidence |
|---|---|---|
| UAT-01 | Load all 5 extracts (AP27, ATP, myScheduling, MMS, revenue) | Rows received/accepted/quarantined; provenance 100% |
| UAT-02 | Reject file: duplicate PK / missing column / invalid rp | File rejected, no partial spine write |
| UAT-03 | Quarantine: unmatched skill, negative FTE, stale >35d | Exception list with owner role |
| UAT-04 | Three reconciliations on pilot data | Variance % within agreed threshold or explained exceptions |
| UAT-05 | Agent drafts brief; commitment blocked without sign-off | Decision log entry precedes commitment |
| UAT-06 | Affordability without revenue extract | Placeholder flag visible in every brief |
| UAT-07 | Rules sprint: ambition→ATP convergence, 5B split, affordability cap (~1/3 revenue growth), reskilling-before-buy, contractor rules | Each rule: example SAP + Oracle line, owner, accepted Y/N, date |
| UAT-08 | Rollback: restore prior cycle spine snapshot | Prior totals reproduced exactly |
| UAT-09 | Channel Routing readiness (Feb): daily extract vs connector decision recorded | Decision in log; cadence tested if daily |

## Handover pack
Runbook (monthly cycle calendar, load order, exception triage), mapping-table ownership + versioning, access list by role, findings/exception registers, known limitations (placeholder affordability, taxonomy mismatches), support/escalation by role, training session + recorded walkthrough, credentials via vault references only (never in pack).

## Exit gate
PASS only if: all UAT cases pass or have signed accepted-risk, reconciliations explained, security gate passed, handover pack accepted by owner roles. Otherwise HOLD with named blockers — no silent go-live.

## Open decisions
Variance thresholds; acceptance evidence definitions per agent; daily myScheduling extract vs optional connector for Feb; deputy/review SLA.

## Scaffold
`scaffold/phase3-production-uat-handover.py` — synthetic UAT registry + reconciliation/gate evaluator; emits gate JSON.
