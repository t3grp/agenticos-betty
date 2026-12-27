# Betty Phase 3 — Rules Sprint

Status: synthetic implementation + self-checks; draft PR, not merged/deployed. Public repo `t3grp/agenticos-betty`: synthetic examples only, no client data, no secrets. Rule owners recorded by role in public artifacts; named individuals live in the decision log outside the public repo.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026), §6 rules-sprint template, §3 reconciliations, §8 workshop checklist.
Scaffold: `../scaffold/phase3-rules-sprint.py` (load by path; hyphenated filename).

## Scope
- In: structured capture of every ATP/AP27 linking rule: `rule_id, description, input_fields, logic, example_pilot_line_a, example_pilot_line_b, owner_role, accepted (Y/N), date` (examples synthetic, one per pilot RP).
- In: priority rules — ambition→ATP convergence, 5B split, affordability cap (~1/3 revenue growth), reskilling-before-buy check, contractor rules.
- In: rules as versioned, testable parameters/predicates consumed by Talent Planning, Affordability, Orchestrator; rule change ⇒ new version + decision-log entry, never silent edit.
- Out: agents inventing or auto-accepting rules; encoding unaccepted rules as production logic; payroll/compensation rules.
- Agents draft rule formulations + synthetic examples; named owners accept/reject.

## Inputs / outputs
- Input: workshop rule decisions, spine fields (§1), extract fields (§4), reconciliation definitions (§3).
- Output: rule register (accepted/rejected/pending with owner + date), synthetic worked examples per rule, test cases per accepted rule, open-questions list with owner + due date.

## Acceptance criteria
- [x] Every priority rule has: description, input fields (all exist in spine/extract spec), deterministic logic, two synthetic worked examples (one per pilot RP), owner role, accepted Y/N, date.
- [x] Unaccepted/pending rules are visibly flagged and excluded from agent logic (or run in labelled shadow mode only).
- [x] Each accepted rule has at least one passing and one failing synthetic test case.
- [x] Conflicting rules (same inputs, different outcomes) detected and escalated, not resolved by code order.
- [x] Rule register versioned; briefs cite rule version used.
- [ ] Deputy/reviewer + review SLA defined so a single approver is not a bottleneck (workshop decision §8).

## Dependencies
- January workshop: rule owners present (RP, Engine, TSC/Finance, CG Lead, TP&O roles), join-key option, month grain, skill taxonomy.
- Extracts Fri 8 Jan 2027 to validate rules against real pilot lines; synthetic harness until then.
- Affordability cap rule blocks Affordability agent leaving placeholder mode.

## Sign-off
- Each rule: its owner role accepts Y/N with date; affordability rules additionally TSC Lead + Finance.
- Register as a whole: TP&O lead role (deputy named in decision log). Decision log: `decision_id, spine_ref, owner, sign_off, timestamp, rationale`.

## Gate
- MVP gate Fri 29 Jan 2027: all priority rules accepted or explicitly deferred with owner + date; accepted rules implemented as versioned parameters with synthetic tests green; agents cite rule versions in briefs. Any priority rule still pending without deferral = gate risk stated plainly.

## Checklist
- [ ] Workshop agenda: priority rules, owners, deputy/SLA, decision format (decide, not brainstorm)
- [x] Rule template issued before workshop; synthetic examples pre-drafted
- [x] Register created; every rule has owner role + status + date
- [x] Accepted rules → versioned parameters + tests; pending rules excluded/shadow-labelled
- [x] Conflict check run across register
- [x] Brief templates cite rule versions
- [x] No client data/secrets/named individuals in public register or examples

## Implementation status (synthetic)

Implemented `phase3_rules_sprint.py`: all 5 priority rules drafted pending with synthetic RP-A/RP-B examples, register versioning (no silent edit), production vs shadow separation, gate-gap + conflict detection, deterministic predicates + passing/failing synthetic test per priority rule (10/10), brief rule-version citation, deputy/SLA validation, open-questions list. No rule is accepted in code — workshop owner acceptance, deputy/SLA decisions remain open; gate gaps stated plainly.

Verification: `python3 backend/app/betty_phase3/phase3_rules_sprint.py` run locally in scratch (code authored for this PR) — ALL CHECKS PASSED. No CI run. Synthetic data only; agents draft, named owners sign off; no autonomous commits.
