# Betty Phase 3 — ATP Sign-off

Status: implemented synthetic module + draft spec; workshop decisions below remain open. Public-repo safe: synthetic data only.
Source: prep decision log + sign-off owners; "agents draft, named owners sign
off commitments; no autonomous headcount/budget/hire commits."

## Purpose
Make an ATP submission an auditable commitment: a frozen snapshot of ATP
lines, reviewed and signed by the accountable owners, with every transition
in the decision log — and no path for a draft, an agent, or a later refresh
to silently change what was signed.

## Scope / non-goals
- In: submission lifecycle, role-based sign-off/quorum, snapshot hashing,
  decision log, supersede/withdraw, expiry, sign-off status for views/briefs.
- Out: identity/authn implementation (use platform SSO), e-signature legal
  effect (workshop/legal decision), editing ATP line content (source system).

## Lifecycle
`DRAFT → IN_REVIEW → SIGNED_OFF | CHANGES_REQUESTED | REJECTED`
- `CHANGES_REQUESTED → DRAFT` (new revision; prior revision retained).
- `SIGNED_OFF → SUPERSEDED` only by a new signed-off submission for the same
  `rp × cycle`; `SIGNED_OFF → WITHDRAWN` only with owner + rationale, and
  views then flag the cycle as unsigned rather than falling back silently.
- Terminal: `REJECTED`, `SUPERSEDED`, `WITHDRAWN`. No transitions out.

## Submission model
- `submission_id, rp, cycle (month), revision, state, created_by (role+ref),
  snapshot_hash, line_count, total_atp_fte, official_flag, created_at`.
- Snapshot = canonical serialisation of ATP lines (`atp_line_id, rp, skill_id,
  month, atp_fte`) sorted by line id; `snapshot_hash = SHA-256(canonical)`.
  Any line change after submission = new revision, new hash; sign-offs bind
  to `(submission_id, revision, snapshot_hash)`, never to a mutable draft.
- Preconditions to enter `IN_REVIEW`: reconciliation exceptions for the cycle
  are zero or each has an owner-accepted waiver; affordability check present
  or explicitly flagged placeholder (prep: flag in every brief).

## Sign-off rules
1. Required signatories by role (prep §8): RP lead (buy), engine lead
   (build), TSC/Finance (affordability). CG lead required when ambition
   variance for the cycle exceeds config threshold. Quorum = all required
   roles; one signature per role; deputy allowed only if pre-registered
   (prep: deputy/review SLA decision) and recorded as deputy.
2. Segregation: submitter cannot sign; an agent identity can draft and
   submit-for-review but can never sign, waive, or override.
3. Each signature records `decision_id, spine_ref=submission_id, owner,
   sign_off (approve|request_changes|reject), timestamp, rationale`
   (prep decision-log grain). `request_changes`/`reject` require rationale.
4. Sign-off expires if not completed within config SLA (default 5 business
   days): state returns to `DRAFT` with a log entry; signatures do not
   carry over to a new revision.
5. `official_submission_flag` in downstream views is true **only** for lines
   in the current `SIGNED_OFF` snapshot for that `rp × cycle`.

## Outputs
- `submit(lines, actor)`, `sign(submission, actor, decision, rationale)`,
  `status(rp, cycle)` → state, missing signatories, hash, signed_at.
- Decision-log export per cycle; unsigned/stale-cycle list for briefs.

## Acceptance criteria
- Happy path: draft → review → all roles sign → SIGNED_OFF; hash stable.
- Submitter signing own submission is refused; agent signing is refused.
- Mutating a line after submission changes hash and invalidates prior
  signatures (new revision required).
- Missing one required role ⇒ not signed off; status names the missing role.
- Superseding keeps prior snapshot readable and marked SUPERSEDED.
- Expired review returns to DRAFT with log entry; old signatures void.

## Workshop decisions
- [ ] Required roles/quorum per RP; CG-lead variance trigger threshold
- [ ] Deputy registration + review SLA (business days)
- [ ] Waiver authority for reconciliation exceptions
- [ ] Legal weight of in-system sign-off vs external approval

## Implementation status

Module: `backend/app/betty_phase3/phase3_atp_signoff.py` (pure Python, stdlib only, synthetic
data only; no client/private data, secrets, or personal names). Agents draft;
named owners sign off -- no autonomous commits. Channel/threshold/taxonomy
values remain configuration pending the workshop decisions above, which are
intentionally left unticked.

- [x] Lifecycle DRAFT->IN_REVIEW->SIGNED_OFF/CHANGES_REQUESTED/REJECTED, SUPERSEDED/WITHDRAWN terminal handling in Registry
- [x] Snapshot SHA-256 bound signatures; revise voids signatures and retains prior revision; signed-off snapshot immutable
- [x] Submitter/agent signing and agent waivers/withdrawals refused; CG lead required over variance threshold; deputies recorded
- [x] Review-SLA expiry (business days) returns to DRAFT with log entry; status/unsigned_cycles/decision-log export
- [x] Verification: `python3 backend/app/betty_phase3/phase3_atp_signoff.py` run locally,
  synthetic self-checks in `__main__` pass (`OK`). No CI run.
- [ ] Workshop decisions above (owners/thresholds/taxonomy) -- still open.
- [ ] Real-extract / signed-in-view verification -- not done; synthetic only.
