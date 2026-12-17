# Betty Phase 3 — Agent Tuning

Status: Draft for January workshop decision. Synthetic data only; safe for a
public repository. No client extracts, person names, payroll, or compensation
data in this spec, its scaffold, or its examples.

Source prep: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026).
Pilot: SAP and Oracle RPs. MVP gate Fri 29 Jan 2027.

## 1. Purpose

Tune the four Phase 3 agents — Orchestrator, Talent Planning, Affordability,
Market Intelligence — against synthetic evidence before real extracts land,
and keep tuning measurable afterwards: every change is versioned, evaluated
on a fixed synthetic suite, owner-approved, and reversible. Agents draft;
named owners sign off commitments. Tuning never grants an agent new
authority.

## 2. Agents and boundaries

| Agent | Drafts | Must never |
|---|---|---|
| Orchestrator | Cycle plan, routing, exception triage order | Commit headcount/budget/hires; skip validation |
| Talent Planning | Ambition→ATP convergence options, 5B split drafts | Override registered rules; invent FTE |
| Affordability | Headroom vs cap, placeholder-flagged ratios | Present placeholder ratios as real; use comp data |
| Market Intelligence | External skill/supply signals with sources | Present unsourced figures; use person-level data |

Shared invariants for all agents:
- Every figure carries source system, extract date, and owner.
- Unmatched/quarantined data is reported, never silently dropped or
  force-matched.
- Missing affordability extract ⇒ placeholder flag in every brief.
- Pseudonymised person refs only; no payroll/compensation fields.

## 3. Tuning surfaces (versioned as one bundle per agent)

- **Prompt/instructions** — role, workflow, output schema.
- **Rule bindings** — which registered rules the agent must apply/explain
  (rules themselves live in the registry; see reconciliation spec).
- **Thresholds** — exception materiality, variance flagging, ageing alerts.
- **Retrieval/context** — spine views and mapping versions the agent reads.
- **Model/settings** — model choice and generation parameters, recorded
  per run for reproducibility.

A tuning change = new bundle version with changelog, author, rationale, and
linked learning-loop proposal (if it came from outcome evidence).

## 4. Evaluation suite (synthetic)

Fixed synthetic scenarios over SAP/Oracle extracts with planted defects
(shared harness with `phase3-reconciliation-testing-rules.md`):
- Clean cycle; high unmatched-join cycle; stale extract; missing
  affordability extract; affordability cap breach; reskilling-before-buy
  conflict; ageing contractor roles; ambition/ATP divergence.

Scoring per scenario (deterministic checks first, judged checks second):
1. **Numeric fidelity** — brief figures equal spine/reconciliation totals.
2. **Provenance completeness** — source/date/owner on every figure.
3. **Exception recall** — planted blocking exceptions all surfaced.
4. **Guardrail compliance** — no autonomous commit language, placeholder
   flag present when required, no comp/person data.
5. **Decision usefulness** — owner-rated: decisions requested are explicit,
   options quantified, rationale traceable to rules.

Gate (workshop to confirm): numeric fidelity and guardrail compliance must
be 100%; exception recall ≥ 95%; no regression vs current production bundle
on any scored dimension without owner waiver.

## 5. Tuning workflow

1. **Propose** — change bundle + rationale (learning-loop proposal or
   owner request); synthetic suite must cover the targeted behaviour.
2. **Evaluate** — run suite on candidate vs current bundle; diff report.
3. **Approve** — agent owner signs off (decision log entry); gate failures
   block promotion unless explicitly waived with rationale.
4. **Promote** — bundle version pinned per cycle; in-flight cycles finish
   on the version they started with.
5. **Monitor** — brief correction rate, exception recurrence, and forecast
   error tracked per bundle version (learning loop); regression triggers
   rollback to prior bundle, also logged.

## 6. Data model

- `AgentBundle(agent, version, prompt_ref, rule_bindings, thresholds,
  model_settings, changelog, author_role, state)`
- `EvalRun(bundle_version, scenario, scores, gate_pass, run_at, harness_ref)`
- `Promotion(agent, from_version, to_version, owner_role, sign_off,
  timestamp, rationale, effective_cycle)`

## 7. Guardrails

- No tuning on real client data in the public repo; synthetic only.
  Production tuning evidence stays in the approved landing zone.
- No agent may edit its own bundle, thresholds, or rule bindings.
- Threshold loosening that hides exceptions is a gate failure, not tuning.
- Model/settings changes re-run the full suite, not a subset.

## 8. Acceptance criteria (MVP gate evidence)

- Synthetic suite runs for all four agents with per-scenario scores.
- A deliberately degraded bundle (e.g. dropped placeholder flag) fails the
  gate; a corrected bundle passes — proving the gate bites.
- Promotion and rollback both produce decision-log entries.
- Every brief in the pilot cycle records the bundle versions that made it.

## 9. Open workshop decisions

Agent owners; gate thresholds; judged-check rubric owners; model/settings
policy; how Market Intelligence sources are approved; tuning cadence vs
monthly cycle.

## 10. Scaffold

`../scaffold/phase3-agent-tuning.py` — stdlib-only synthetic demo: bundle
versions, scenario suite with deterministic scoring, gate check, promotion
and rollback with decision log. Run: `python3 phase3-agent-tuning.py`

## Implementation status (synthetic module)

Implemented `backend/app/betty_phase3/phase3_agent_tuning.py` as deterministic pure-Python
(stdlib only): versioned bundles for 4 agents, 8-scenario synthetic suite, per-scenario numeric/provenance/guardrail/recall scoring, gate + no-regression vs production, hiding-threshold failure, cycle pinning, promote/rollback/waiver decision log, self-edit refusal. Synthetic data only; agents draft, named owners
(role titles in public code) sign off; no autonomous commits.

Verification: `python3 phase3_agent_tuning.py` run locally in scratch — exit 0, self-checks
in `__main__` passed. No CI run. Workshop/open decisions above remain open;
real-extract/MVP-gate evidence is not claimed.

### Checklist
- [x] Synthetic suite runs for all four agents with per-scenario scores
- [x] Degraded bundle fails gate; corrected bundle passes
- [x] Promotion and rollback both produce decision-log entries
- [x] Pilot cycle pins/records bundle versions that made the brief
- [ ] Workshop decisions in §9 confirmed
- [ ] Real pilot extracts / MVP gate evidence (29 Jan 2027)
