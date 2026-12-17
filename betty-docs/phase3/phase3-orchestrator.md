# Betty Phase 3 — Orchestrator

Repo: `t3grp/agenticos-betty` (public). Synthetic data only; no client data, secrets, payroll, or compensation fields.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026). Pilot: SAP and Oracle.
Scaffold: `scaffold/phase3-orchestrator.py`

## Scope
- Coordinate Phase 3 agents (Talent Planning, Affordability, Market Intelligence, Channel Routing later) over the talent spine: sequence runs, assemble briefs, run the three reconciliations, route exceptions and drafts to named sign-off owners, write decision-log entries.
- Reconciliations: (1) revenue → official ATP submission, (2) account ambition → RP line, (3) capability/skill demand → RP line. Each: matched total, unmatched total, variance %, exception list with owner.
- Rules sprint with AO Futurist: capture each ATP/AP27 linking rule as `rule_id, description, input fields, logic, example SAP line, example Oracle line, owner, accepted Y/N, date`. Priority: ambition→ATP convergence, 5B split, affordability cap (~1/3 revenue growth), reskilling-before-buy check, contractor rules.
- Hard rule: agents draft; named owners sign off. No autonomous headcount/budget/hire commits.

## Acceptance criteria
- [ ] On synthetic spine data, one orchestrated run produces a brief with all three reconciliations and exception lists with owners.
- [ ] Every figure in brief carries source system, extract date, owner; placeholder affordability ratios flagged if revenue extract missing.
- [ ] Draft commitments cannot transition to signed-off without named owner + timestamp + rationale in decision log.
- [ ] Unmatched/quarantined rows surface as exceptions, never silently dropped or auto-committed.
- [ ] Rules are versioned data (accepted Y/N + date), not hard-coded silently; rejected rules do not run.
- [ ] Acceptance evidence per agent: input files, output brief, reconciliation variance, sign-off log entry.

## Dependencies
- Talent spine loading (`phase3-talent-spine-data-loading.md`) and join key (`phase3-workshop-join-key.md`).
- AO Futurist rules sprint + deputy/review SLA; sign-off owner roster.
- Talent Planning 5B output (`phase3-talent-planning-5b.md`).

## Sign-off owner
- Orchestrated brief: AO Futurist/TP&O. Commitments: RPs (buy), Engine leads (build), TSC/Finance (affordability), CG Leads, Scouts/Connectors.

## Gate
- MVP gate Fri 29 Jan 2027: synthetic end-to-end run + reconciliations + sign-off log demonstrated; real-data run only after 8 Jan extracts pass loading validation.

## Checklist
- [ ] Run sequencing + brief assembly implemented on synthetic data
- [ ] Three reconciliations with variance % + exception owners
- [ ] Decision-log write path with sign-off state machine (draft → signed-off, owner-gated)
- [ ] Rules registry (AO Futurist template) wired in
- [ ] Placeholder-affordability flagging verified
- [ ] No autonomous commit path exists (tested)
