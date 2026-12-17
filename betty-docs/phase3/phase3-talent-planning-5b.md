# Betty Phase 3 — Talent Planning (5B)

Repo: `t3grp/agenticos-betty` (public). Synthetic data only; no client data, secrets, payroll, or compensation fields. Person references pseudonymised.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026). Pilot: SAP and Oracle.
Scaffold: `scaffold/phase3-talent-planning-5b.py`

## Scope
- Split ambition-line demand FTE (account × RP × skill × month) across the 5B channels and reconcile the split to ATP lines and open roles. Channel taxonomy (commonly build / buy / borrow / bot / balance) to be confirmed at workshop — do not hard-code as settled until AO Futurist/TP&O accepts the rule.
- Apply priority rules from AO Futurist's rules sprint: ambition→ATP convergence, 5B split, affordability cap (~1/3 revenue growth), reskilling-before-buy check, contractor rules.
- Output is a draft plan per RP/skill/month for owner sign-off; no autonomous headcount/budget/hire commits.

## Acceptance criteria
- [ ] For each ambition line, 5B allocations sum exactly to demand FTE (no over/under-allocation); rounding rule documented.
- [ ] Reskilling-before-buy check runs before any buy allocation is proposed; violations flagged as exceptions with owner.
- [ ] Affordability cap applied using affordable line; if revenue extract missing, placeholder ratios flagged in output.
- [ ] Contractor rules enforced as accepted rules only (rule_id, owner, accepted Y/N, date).
- [ ] Split reconciles to ATP FTE per RP × skill × month; variance % and unmatched lines reported.
- [ ] Synthetic SAP + Oracle examples (one each, per rules template) pass; acceptance evidence = input files, output brief, reconciliation variance, sign-off log entry.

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
- [ ] Allocation + rounding + sum invariant implemented/tested
- [ ] Reskilling-before-buy and contractor checks wired as versioned rules
- [ ] Affordability cap + placeholder flagging verified
- [ ] ATP reconciliation variance reported per RP/skill/month
- [ ] Draft-only output; owner sign-off required (tested)
