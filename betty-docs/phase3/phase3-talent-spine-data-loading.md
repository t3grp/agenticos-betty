# Betty Phase 3 — Talent Spine Data Loading

Repo: `t3grp/agenticos-betty` (public). Synthetic data only; no client data, secrets, payroll, or compensation fields. Person references pseudonymised.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026). Pilot: SAP and Oracle.
Scaffold: `scaffold/phase3-talent-spine-data-loading.py`

## Scope
- Load monthly extracts (CSV/Parquet, UTF-8, header row, `betty_<extract>_<yyyymmdd>.csv`, approved landing zone only) into the talent spine: account ambition, ambition line, ATP line, affordable line, open role, booked reinventor, decision log.
- Extracts: AP27 account plans, ATP lines, myScheduling open roles, MMS pipeline, revenue/affordability. Field lists and validation per source spec §4.
- Every figure carries source system, extract date, and owner. Provenance per record: source file, load timestamp, row hash.
- Out of scope: payroll/compensation, person names, daily Channel Routing cadence (Feb; needs daily myScheduling extract or optional connector).

## Acceptance criteria
- [ ] Reject whole file on: missing required columns, duplicate primary keys, invalid month/RP.
- [ ] Quarantine row (not reject file) on: unmatched account/skill, negative FTE/revenue, stale `extract_date` >35 days for monthly cycle.
- [ ] Per-load exception report: rows received/accepted/quarantined, unmatched join %, variance vs prior cycle.
- [ ] Pilot validation enforced: AP27 `rp ∈ {SAP, Oracle}`, revenue ≥0; ATP `atp_line_id` unique, official flag boolean; roles `role_id` unique, status ∈ open/filled/cancelled, ageing ≥0; MMS probability 0–1.
- [ ] Synthetic harness with planted join mismatches loads end-to-end; acceptance evidence = input files, output brief, reconciliation variance, sign-off log entry.
- [ ] Missing revenue/affordability extract flags placeholder ratios in every downstream brief.

## Dependencies
- Join-key decision + canonical mapping tables (`phase3-workshop-join-key.md`).
- Extract owners and Fri 8 Jan 2027 delivery; approved landing zone.
- Revenue/affordability owner: TSC Lead and Finance.

## Sign-off owner
- Load acceptance: AO Futurist/TP&O (exceptions/mappings). Affordability inputs: TSC Lead + Finance.
- Agents draft; named owners sign off commitments.

## Gate
- MVP gate Fri 29 Jan 2027: synthetic harness green + first real monthly load reconciled (matched/unmatched/variance reported) before Orchestrator/Talent Planning outputs are treated as commitments.

## Checklist
- [ ] Extract schemas + validators implemented per §4
- [ ] Reject vs quarantine rules implemented per §5
- [ ] Provenance (source file, timestamp, row hash) stored per record
- [ ] Exception report generated per load
- [ ] Synthetic SAP/Oracle harness with planted mismatches passing
- [ ] Landing-zone + cadence confirmed; Feb daily-vs-connector decision recorded
