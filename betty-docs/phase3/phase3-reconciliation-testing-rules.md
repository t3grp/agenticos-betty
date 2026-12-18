# Betty Phase 3 — Reconciliation, Testing & Rules

Status: Draft for January workshop decision. Synthetic data only; safe for a
public repository. No client extracts, person names, payroll, or compensation
data in this spec, its scaffold, or its examples.

Source prep: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026).
Pilot: SAP and Oracle RPs. Extracts due Fri 8 Jan 2027; MVP gate Fri 29 Jan 2027.

## 1. Purpose

Prove the talent spine joins up before anyone plans on it: three
reconciliations over the composite join key, strict extract validation with
quarantine (never silent drops), a versioned rule registry from the rules
sprint, and a synthetic test harness with planted mismatches so acceptance
evidence exists before real extracts land.

## 2. Join key (prep Option A, B stored from day one)

- Ambition line: `rp + skill_id + month + account_id`
- ATP lines join on `rp + skill_id + month`
- Open roles join on `account_id + rp + skill_id`
- Every line also gets a T3 surrogate `spine_line_id` with a cross-reference
  to source IDs (AP27 line, ATP line, scheduling role), so a later move to
  canonical client IDs (Option C) is a mapping change, not a rebuild.
- Canonical account/skill mapping tables: TP&O-owned, versioned in spine.

## 3. The three reconciliations

Each outputs: matched total, unmatched total, variance %, exception list
with owner. Variance is never netted across RPs or skills.

1. **Revenue → official ATP submission** — affordable FTE implied by
   revenue/growth vs ATP lines flagged `official_submission_flag`.
2. **Account ambition → RP line** — sum of ambition lines per RP × month
   vs ATP FTE per RP × month.
3. **Capability/skill demand → RP line** — demand FTE per RP × skill ×
   month vs ATP FTE at the same grain; open-role FTE reported alongside.

Gate (workshop to confirm, scaffold default): unmatched join % ≤ 5% and
|variance| ≤ 10% per reconciliation per RP, else blocking exceptions.

## 4. Extract validation (prep §4–§5)

Format: CSV/Parquet, UTF-8, header row, `betty_<extract>_<yyyymmdd>.csv`,
approved landing zone only, monthly MVP cadence.

Reject whole file:
- Missing required columns; duplicate primary keys; invalid month or RP
  (pilot RP ∈ {SAP, Oracle}).

Quarantine row (load continues, row excluded + reported):
- Unmatched account/skill after canonical mapping; negative FTE/revenue;
  probability outside 0–1; ageing_days < 0; extract_date > 35 days stale
  for the monthly cycle.

Per-load exception report: rows received/accepted/quarantined, unmatched
join %, variance vs prior cycle. Provenance per spine record: source file,
load timestamp, row hash. Payroll/compensation columns, if ever present,
reject the file — they are out of scope by design.

## 5. Rule registry (rules sprint, prep §6)

Every linking/planning rule is a registered, owned, testable record:
`rule_id, description, input fields, logic, example SAP line, example
Oracle line, owner, accepted Y/N, date, version, effective_cycle`.

Priority rules for the sprint:
- Ambition → ATP convergence (how gaps close over months).
- 5B split (build/buy/borrow/bot/boost proportions — workshop defines).
- Affordability cap (~1/3 of revenue growth as headcount growth ceiling).
- Reskilling-before-buy check.
- Contractor rules (caps, ageing, conversion).

Rules execute deterministically over spine fields; agent prose never
overrides a rule outcome — it explains it. Rule changes follow the
learning-loop proposal/sign-off path and must pass synthetic tests first.

## 6. Synthetic test harness

- Generator produces synthetic SAP/Oracle extracts matching prep §4 schemas,
  with planted defects at known rates: skill-taxonomy mismatches, account
  naming variants, duplicate keys, stale dates, negative FTE, unmatched
  roles. Planted-defect manifest is the test oracle.
- Test layers:
  1. **Schema/validation** — reject vs quarantine behaviour per §4.
  2. **Join/reconciliation** — matched/unmatched/variance equal manifest
     expectations exactly.
  3. **Rules** — each registered rule has ≥1 passing and ≥1 failing
     synthetic case per pilot RP.
  4. **Regression** — prior-cycle synthetic snapshot reproduces identical
     outputs under its mapping/rule versions.
- Acceptance evidence per agent (Orchestrator, Talent Planning,
  Affordability, Market Intelligence): input files, output brief,
  reconciliation variance, sign-off log entry.

## 7. Data model

- `LoadReport(extract, source_file, rows_received, accepted, quarantined,
  unmatched_join_pct, variance_vs_prior, loaded_at)`
- `ReconResult(kind, rp, month, matched, unmatched, variance_pct, gate_pass)`
- `Rule(rule_id, description, inputs, logic_ref, owner_role, accepted,
  version, effective_cycle)`
- `QuarantineRow(extract, row_ref, reason, owner_role, state)`

## 8. Acceptance criteria (MVP gate evidence)

- Synthetic harness detects 100% of planted reject/quarantine defects.
- Three reconciliations reproduce manifest matched/unmatched/variance.
- Gate failure produces blocking exceptions with owners, not silent passes.
- Each priority rule has synthetic pass/fail cases for SAP and Oracle.
- Re-running a prior cycle under its versions is bit-identical in totals.

## 9. Open workshop decisions

Gate thresholds; canonical account list and skill taxonomy source; month
grain; 5B definitions; affordability cap exact formula; rule owners and
acceptance process; daily extract vs connector for February Channel Routing.

## 10. Scaffold

`../scaffold/phase3-reconciliation-testing-rules.py` — stdlib-only synthetic
harness: generates extracts with planted defects, validates, reconciles,
evaluates sample rules, and asserts against the defect manifest. Run:
`python3 phase3-reconciliation-testing-rules.py`

## Implementation status (synthetic module)

Implemented `backend/app/betty_phase3/phase3_reconciliation_testing_rules.py` as deterministic pure-Python
(stdlib only): reject-vs-quarantine validation (schema/PK/month/RP/forbidden comp columns; unmatched account/skill, negative, probability, ageing, stale), row hash + spine_line_id provenance, three reconciliations per RP (never netted) with gate exceptions, 5 priority rules with pass/fail cases per RP, deterministic re-run. Synthetic data only; agents draft, named owners
(role titles in public code) sign off; no autonomous commits.

Verification: `python3 phase3_reconciliation_testing_rules.py` run locally in scratch — exit 0, self-checks
in `__main__` passed. No CI run. Workshop/open decisions above remain open;
real-extract/MVP-gate evidence is not claimed.

### Checklist
- [x] Synthetic harness detects 100% of planted reject/quarantine defects
- [x] Three reconciliations reproduce matched/unmatched/variance
- [x] Gate failure produces blocking exceptions with owners
- [x] Each priority rule has synthetic pass/fail cases for SAP and Oracle
- [x] Re-running prior cycle inputs is bit-identical in totals
- [ ] Workshop decisions in §9 confirmed
- [ ] Real pilot extracts / MVP gate evidence (29 Jan 2027)
