# Betty Phase 3 — Pilot AO Brief

Status: synthetic implementation + self-checks; draft PR, not merged/deployed. Public repo `t3grp/agenticos-betty`: synthetic data only, no client data, no secrets, pseudonymised person refs only, no payroll/compensation fields.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026), §1 talent spine, §3 reconciliations, §7 acceptance evidence. "AO" kept as-is from the Phase 3 proposal (pilot on real AO data); expansion/recipient role to be confirmed at workshop — do not assume.
Scaffold: `../scaffold/phase3-pilot-ao-brief.py` (load by path; hyphenated filename).

## Scope
- In: one pilot brief per cycle for the two pilot RPs, assembled by the Orchestrator from Talent Planning, Affordability, and Market Intelligence outputs over the talent spine: account ambition, ATP lines, affordable lines, open roles, booked reinventors (pseudonymised), decision log.
- In: three reconciliations — (1) revenue → official ATP submission, (2) account ambition → RP line, (3) capability/skill demand → RP line — each with matched total, unmatched total, variance %, exception list with owner.
- In: placeholder/staleness/rule-version flags carried through from source agents; every figure carries source system, extract date, owner.
- Out: autonomous headcount/budget/hire commits, person names, payroll/comp, publishing outside approved audience, Feb Channel Routing daily cadence (needs daily extract or optional connector — separate decision).

## Inputs / outputs
- Inputs: AP27 account plans, ATP lines, myScheduling open roles, MMS pipeline, revenue/affordability extracts (§4 formats; monthly MVP cadence; approved landing zone; delivery Fri 8 Jan 2027).
- Join key: Option A composite (`rp + skill_id + month + account_id` ambition; ATP `rp + skill_id + month`; roles `account_id + rp + skill_id`), Option B surrogate `spine_line_id` stored from day one.
- Output: brief (sections per RP + reconciliations + exceptions + decisions needed) and acceptance-evidence pack: input files, output brief, reconciliation variance, sign-off log entry (§7).

## Acceptance criteria
- [x] Synthetic harness first: planted join mismatches appear as unmatched totals + exceptions with owners; matched variance % correct on known fixtures.
- [x] No figure without source/extract-date/owner; placeholder affordability and stale market signals flagged in-brief, not footnoted away.
- [x] Brief states join-key option, rule-register version, extract dates, and data classification handling.
- [x] Decisions-needed section lists each commitment with proposed owner; brief itself commits nothing.
- [x] Pseudonymisation verified: no person names, no payroll/comp fields anywhere in brief or evidence pack.
- [x] Re-running on same inputs produces identical brief (deterministic assembly; timestamps only in provenance block).

## Dependencies
- Extract owners + Fri 8 Jan 2027 delivery for both pilot RPs; canonical account/skill mapping tables (TP&O-owned, versioned).
- Rules sprint accepted priority rules; Affordability real (non-placeholder) inputs or explicit placeholder labelling.
- Workshop: AO brief recipient/audience, sign-off owners, exit-gate evidence definitions, month grain.

## Sign-off
- RP lines: RP owners (buy); build lines: Engine leads; affordability: TSC Lead + Finance; account ambition: CG Leads.
- Each sign-off in decision log: `decision_id, spine_ref, owner, sign_off, timestamp, rationale`. Agents draft; named owners sign off.

## Gate
- MVP gate Fri 29 Jan 2027: brief produced from real pilot AO extracts (not only synthetic), three reconciliations with variance + exceptions, evidence pack complete, sign-offs recorded. If extracts slipped, gate evidence is synthetic-only and labelled as such — not presented as real-data MVP.

## Checklist
- [ ] Workshop: AO recipient/audience, sign-off owners, evidence definitions, join-key option
- [x] Brief template + evidence-pack template agreed before extracts land
- [x] Synthetic harness green incl. planted mismatches, placeholder + stale flags
- [x] Extract validation/exception report wired into brief (received/accepted/quarantined)
- [x] Pseudonymisation + no-payroll/comp check on brief and fixtures
- [x] Determinism check: same inputs ⇒ identical brief body
- [x] No client data/secrets in repo, fixtures, brief samples, or logs

## Implementation status (synthetic)

Implemented `phase3_pilot_ao_brief.py`: spine-line validation, three reconciliations (revenue→ATP, ambition→RP, capability→RP) with matched-only variance % and both-side unmatched exceptions with owners/provenance, placeholder/stale flags in-brief, join-key/rule-version/classification header, decisions-needed with owners (commits nothing), deterministic render, evidence pack with brief hash + empty sign-off log, pseudonymisation token check. Workshop AO recipient/sign-off owners remain open.

Verification: `python3 backend/app/betty_phase3/phase3_pilot_ao_brief.py` run locally in scratch (code authored for this PR) — ALL CHECKS PASSED. No CI run. Synthetic data only; agents draft, named owners sign off; no autonomous commits.
