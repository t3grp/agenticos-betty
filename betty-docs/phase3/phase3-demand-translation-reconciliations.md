# Betty Phase 3 — Demand Translation & Reconciliations

Status: draft spec, synthetic data only. Safe for a public repo: fictional
accounts/skills, role titles instead of people, no production identifiers.

## Purpose
Translate account ambition into RP/skill/month demand on the talent spine and
prove, with three reconciliations, that ambition, official ATP submission,
and skill demand agree — or list exactly where they do not, with owners.

## Inputs (extract spec, prep note §4)
- AP27 account plans: `account_id, account_name, rp, cg_lead, month,
  ap27_revenue, ambition_headcount, strategic_initiative_flag, extract_date`
- ATP lines: `atp_line_id, rp, skill_id, skill_name, month, atp_fte,
  official_submission_flag, submission_date, extract_date`
- Revenue/affordability: `rp, month, revenue, revenue_growth_rate,
  headcount_baseline, extract_date`
- Canonical mapping tables: account variants → `account_id`, skill variants
  → `skill_id` (versioned in spine, owned by the planning lead role).

## Join key
MVP = Option A composite natural key, Option B surrogate stored from day one:
- Ambition line: `rp + skill_id + month + account_id`
- ATP line joins on `rp + skill_id + month`
- Open role joins on `account_id + rp + skill_id`
- Each line also gets `spine_line_id` + cross-ref to source IDs, so a later
  move to canonical source IDs (Option C) is a mapping change, not a rebuild.
Unmatched lines go to an exception queue; never dropped, never force-matched.

## Translation rules (rules-sprint template)
Each rule captured as: `rule_id, description, input fields, logic, example
SAP line, example Oracle line, owner, accepted Y/N, date`.
Priority rules: ambition→ATP convergence, 5B split, affordability cap
(~1/3 of revenue growth — placeholder ratio until Finance-owned revenue
extract lands; flag in every brief), reskilling-before-buy check,
contractor rules. Rules are versioned; a brief cites the rule-set version.

## The three reconciliations
1. Revenue → official ATP submission: affordable FTE vs submitted ATP FTE
   per `rp × month`.
2. Account ambition → RP line: summed ambition-line `demand_fte` vs ATP
   `atp_fte` per `rp × skill_id × month`.
3. Capability/skill demand → RP line: skill demand (incl. open roles) vs
   ATP line per `rp × skill_id × month`.
Each outputs: matched total, unmatched total, variance % =
`(left - right) / max(|right|, epsilon)`, and an exception list
(key, left, right, delta, owner, suggested action). Tolerance is a config
value (default 1%); breaches need owner sign-off in the decision log.

## Validation / exceptions (prep note §5)
Reject file: missing columns, duplicate primary keys, invalid month/rp.
Quarantine row: unmatched account/skill, negative FTE/revenue, stale
extract. Per-load report: received/accepted/quarantined, unmatched join %,
variance vs prior cycle. Provenance per record: source file, load timestamp,
row hash, source system, extract date, owner.

## Guardrails
Agents draft translations and reconciliations; named owners sign off
commitments. No autonomous headcount/budget/hire commits. Payroll/comp data
excluded; person refs pseudonymised.

## Acceptance evidence
Synthetic SAP/Oracle harness with planted join mismatches: reconciliation
outputs reproduce planted variances, exceptions carry owners, decision-log
entry records sign-off. MVP gate evidence = input files + output brief +
variance report + sign-off log.

## Scaffold
`../scaffold/phase3-demand-translation-reconciliations.py` — synthetic
ambition/ATP lines, Option A joins, all three reconciliations, exception
list. Standard library only.

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_demand_translation_reconciliations.py` as real pure-Python
(standard library only, synthetic data only, no cloud/network calls):
Validated ambition/ATP/affordable lines (pilot RP, month, non-negative), Option A joins + Option B spine ids + provenance/row hash, canonical mapping helper (unmatched -> exception, never force-matched), versioned translation-rule registry, all three reconciliations (official ATP only; draft excluded) with matched/unmatched/variance %/exceptions+owners+suggested actions, placeholder affordability flag, variance-vs-prior, decision-log sign-off of tolerance breaches.

Agents draft; named owners sign off. No autonomous headcount/budget/hire
commitments. No client/private data, secrets, or personal names.

Verification: `python3 backend/app/betty_phase3/phase3_demand_translation_reconciliations.py` run locally in
scratch (not in a repo clone) — exit 0, self-check assertions pass,
prints `OK`. No CI/tests run (per instructions); no deploy.

### Checklist
- [x] Synthetic SAP/Oracle harness with planted unmapped-skill mismatch reproduced
- [x] Three reconciliations with matched/unmatched/variance/exceptions+owners
- [x] Placeholder affordability flagged; draft ATP excluded
- [x] Decision-log sign-off entry for breaches (synthetic)
- [ ] Real pilot extracts + owner sign-off at MVP gate
