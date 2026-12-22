# Betty Phase 3 — Talent Planning (5B)

Repo: `t3grp/agenticos-betty` (public). Synthetic data only; no client data, secrets, payroll, or compensation fields. Person references pseudonymised.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026). Pilot: SAP and Oracle.
Scaffold: `scaffold/phase3-talent-planning-5b.py`

## Scope
- Split ambition-line demand FTE (account × RP × skill × month) across the 5B channels and reconcile the split to ATP lines and open roles. Channel taxonomy (commonly build / buy / borrow / bot / balance) to be confirmed at workshop — do not hard-code as settled until AO Futurist/TP&O accepts the rule.
- Apply priority rules from AO Futurist's rules sprint: ambition→ATP convergence, 5B split, affordability cap (~1/3 revenue growth), reskilling-before-buy check, contractor rules.
- Output is a draft plan per RP/skill/month for owner sign-off; no autonomous headcount/budget/hire commits.

## Acceptance criteria
- [x] For each ambition line, 5B allocations sum exactly to demand FTE (no over/under-allocation); rounding rule documented.
- [x] Reskilling-before-buy check runs before any buy allocation is proposed; violations flagged as exceptions with owner.
- [x] Affordability cap applied using affordable line; if revenue extract missing, placeholder ratios flagged in output.
- [x] Contractor rules enforced as accepted rules only (rule_id, owner, accepted Y/N, date).
- [x] Split reconciles to ATP FTE per RP × skill × month; variance % and unmatched lines reported.
- [x] Synthetic SAP + Oracle examples (one each, per rules template) pass; acceptance evidence = input files, output brief, reconciliation variance, sign-off log entry.

## Dependencies
- Join key + mappings (`phase3-workshop-join-key.md`); spine loading (`phase3-talent-spine-data-loading.md`).
- AO Futurist rules sprint (5B split rule accepted); affordability inputs from TSC Lead + Finance.
- Orchestrator routing/sign-off (`phase3-orchestrator.md`).

## Sign-off owner
- Plan: RPs (buy) and Engine leads (build); affordability: TSC/Finance; rule acceptance: AO Futurist/TP&O.

## Gate
- MVP gate Fri 29 Jan 2027: synthetic 5B split reconciled to ATP with sign-off log entry; real plan only on validated 8 Jan extracts.

## Checklist
- [ ] 5B taxonomy confirmed at workshop
- [x] Allocation + rounding + sum invariant implemented/tested
- [x] Reskilling-before-buy and contractor checks wired as versioned rules
- [x] Affordability cap + placeholder flagging verified
- [x] ATP reconciliation variance reported per RP/skill/month
- [x] Draft-only output; owner sign-off required (tested)

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_talent_planning_5b.py` as pure-Python deterministic logic (synthetic only): 5B split with largest-remainder 2dp rounding summing exactly to demand FTE, reskilling-before-buy reservation to build before any buy allocation, accepted-only contractor rules capping borrow share (unaccepted rules flagged, not enforced), affordability cap (~1/3 revenue-growth ceiling bounded by affordable FTE) with over-cap and placeholder exceptions, ATP reconciliation variance per RP/skill/month with unmatched flags, and draft-only plans (`commit_plan` refuses unsigned drafts). Synthetic SAP and Oracle examples pass.

Verification: `python3 backend/app/betty_phase3/phase3_talent_planning_5b.py` run locally on synthetic data only — self-checks passed (exit 0). No CI/tests run, per instructions. Draft PR only; not merged, not Ready, not deployed. Agents draft; named owners sign off.

Blockers / not done: 5B taxonomy remains unconfirmed at workshop (flagged on every plan by default), unchecked above; real plan gated on validated extracts and owner sign-off.
