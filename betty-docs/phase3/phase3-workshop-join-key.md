# Betty Phase 3 — Workshop Join-Key Decision

Repo: `t3grp/agenticos-betty` (public). Synthetic data only; no client data, secrets, payroll, or compensation fields.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026). Pilot: SAP and Oracle.
Scaffold: `scaffold/phase3-workshop-join-key.py`

## Scope
- Decide in the January workshop (decide, not brainstorm) how account ambition joins to ATP lines and open roles.
- Options: **A** composite natural key (`rp+skill_id+month+account_id`; ATP on `rp+skill_id+month`; roles on `account_id+rp+skill_id`) — recommended for MVP; **B** T3 spine surrogate `spine_line_id` + source cross-reference, stored from day one; **C** client canonical IDs only, only if alignment is proven with sample extracts.
- Canonical account and skill mapping tables (versioned in spine), month grain (calendar vs fiscal), RP list for SAP/Oracle pilot.
- Out of scope: new client system IDs, payroll/comp data, autonomous headcount/budget/hire commits.

## Acceptance criteria
- [ ] One option (A/B/C) recorded in decision log with rationale, owner, sign-off, timestamp.
- [ ] Canonical account list and skill taxonomy source named, with mapping-table owners.
- [ ] Month grain and pilot RP list (`SAP`, `Oracle`) confirmed.
- [x] Synthetic SAP/Oracle lines with planted mismatches join deterministically; unmatched lines land in exception queue, never silently dropped.
- [x] Three reconciliations run on synthetic data: (1) revenue → official ATP submission, (2) account ambition → RP line, (3) capability/skill demand → RP line; each outputs matched total, unmatched total, variance %, exception list with owner.
- [x] Surrogate `spine_line_id` assigned from day one even if Option A is chosen (enables B migration).

## Dependencies
- Sample/synthetic extracts per extract spec (AP27, ATP, myScheduling); real extracts due Fri 8 Jan 2027.
- AO Futurist/TP&O mapping ownership; AO Futurist deputy / review SLA.
- Talent spine record set (see `phase3-talent-spine-data-loading.md`).

## Sign-off owner
- Decision: AO Futurist/TP&O (mapping tables, exception review). Contributors: RPs, CG Leads.
- Agents draft; named owners sign off. No autonomous commits.

## Gate
- Workshop exit gate: decision + mapping owners + month grain recorded before extract loading is built against real data. Feeds MVP gate Fri 29 Jan 2027.

## Checklist
- [ ] Join-key option A/B/C decided
- [ ] Canonical account/skill mapping owners named
- [ ] Spine fields and month grain confirmed
- [ ] Sign-off owners confirmed (RPs buy, Engine leads build, TSC/Finance affordability, CG Leads, Scouts/Connectors)
- [ ] AO Futurist deputy / review SLA agreed
- [ ] Extract owners + Fri 8 Jan delivery commitment
- [ ] Exit-gate acceptance evidence defined
- [ ] Daily extract vs myScheduling connector (Feb Channel Routing, SGD 6,500) decided

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_workshop_join_key.py` as pure-Python deterministic logic (synthetic only): canonicalisation with ambiguity refusal, idempotent SHA-256-derived `spine_line_id` from the Option A composite key, ambition/ATP/role joins with an owner-tagged exception queue (planted AL-2/ROLE-2 mismatches surface, nothing dropped), the three reconciliations (matched/unmatched/variance %/exceptions with owner), and `record_decision` validation (rationale, mapping owners, sign-off owner, timestamp, month grain, SAP/Oracle pilot; Option C refused without proven alignment). This records a human workshop decision; it does not make one, and there is no commit path.

Verification: `python3 backend/app/betty_phase3/phase3_workshop_join_key.py` run locally on synthetic data only — self-checks passed (exit 0). No CI/tests run, per instructions. Draft PR only; not merged, not Ready, not deployed. Agents draft; named owners sign off.

Blockers / not done: Workshop decision itself (A/B/C), canonical mapping owners, month grain, deputy/SLA, extract commitments and the daily-vs-connector decision remain human items above, unchecked.
