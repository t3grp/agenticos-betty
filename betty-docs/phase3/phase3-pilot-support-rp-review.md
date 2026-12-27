# Betty Phase 3 — Pilot Support & RP Review

Status: Draft for January workshop decision. Synthetic data only; safe for a
public repository. No client extracts, person names, payroll, or compensation
data in this spec, its scaffold, or its examples.

Source prep: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026).
Pilot scope: two RPs (SAP, Oracle). Extracts due Fri 8 Jan 2027; MVP gate
Fri 29 Jan 2027.

## 1. Purpose

Give each pilot RP a repeatable review cycle over the talent spine: agents
draft a review brief from the monthly extracts, surface exceptions, and record
the RP's decisions — without ever committing headcount, budget, or hires
autonomously. Named owners sign off every commitment.

## 2. Scope

In scope (MVP):
- Monthly review pack per RP: ambition vs ATP vs open roles vs affordability.
- Exception queue (unmatched joins, stale extracts, variance breaches).
- Decision log capture with owner, sign-off, timestamp, rationale.
- Review states and SLA tracking (draft → in review → signed off / returned).

Out of scope:
- Autonomous headcount/budget/hire commits (explicitly prohibited).
- Daily Channel Routing (February; needs daily extract or connector decision).
- Payroll/compensation fields anywhere in inputs, outputs, or logs.
- Scale-out beyond SAP/Oracle until the MVP gate passes.

## 3. Inputs (per prep extract spec)

CSV/Parquet, UTF-8, header row, `betty_<extract>_<yyyymmdd>.csv`, approved
landing zone only, monthly cadence for MVP:

| Extract | Key fields used in review |
|---|---|
| AP27 account plans | account_id, rp, cg_lead, month, ap27_revenue, ambition_headcount |
| ATP lines | atp_line_id, rp, skill_id, month, atp_fte, official_submission_flag |
| Open roles | role_id, account_id, rp, skill_id, level, location, channel, ageing_days, status |
| MMS pipeline | opportunity_id, account_id, rp, stage, expected_revenue, probability |
| Revenue/affordability | rp, month, revenue, revenue_growth_rate, headcount_baseline |

Every figure in the brief carries source system, extract date, and owner.
If the revenue/affordability extract is missing, affordability runs on
placeholder ratios and every brief must flag that prominently.

## 4. Join model

MVP uses prep Option A (composite natural key), storing Option B surrogate
IDs from day one:
- Ambition line: `rp + skill_id + month + account_id`
- ATP line joins on `rp + skill_id + month`
- Open role joins on `account_id + rp + skill_id`
- Canonical account/skill mapping tables owned by TP&O, versioned in spine.
- Unmatched lines go to the exception queue; they are never silently dropped
  or force-matched.

## 5. Review workflow

1. **Load & validate** — reject file on missing columns, duplicate primary
   keys, invalid month/RP; quarantine rows with unmatched account/skill,
   negative FTE/revenue, or extract_date older than 35 days (monthly cycle).
2. **Reconcile** — run the three reconciliations (see
   `phase3-reconciliation-testing-rules.md`): revenue → official ATP
   submission; account ambition → RP line; skill demand → RP line.
3. **Draft brief** — agent produces per-RP brief: headline variance, top
   exceptions by FTE impact, ageing open roles, affordability headroom,
   decisions requested. Drafts are labelled DRAFT until signed off.
4. **RP review** — RP lead (buy decisions), Engine leads (build), TSC/Finance
   (affordability), CG Leads (account ambition) review their sections.
   Each can accept, amend with rationale, or return for rework.
5. **Sign-off & decision log** — every commitment writes a decision-log row:
   `decision_id, spine_ref, owner, sign_off, timestamp, rationale`.
   No sign-off, no commitment; the brief cannot move to SIGNED_OFF with
   open blocking exceptions unless the owner records an explicit waiver.
6. **Publish** — signed brief + exception report + decision log are the
   cycle's acceptance evidence.

Review SLA and deputy cover are workshop decisions (prep §8); the scaffold
models `review_sla_days` and `deputy_owner` as configuration, not constants.

## 6. Data model (spine subset)

- `ReviewCycle(cycle_id, rp, month, state, extract_dates, created_at)`
- `BriefSection(section, owner_role, state, variance_pct, exception_count)`
- `Exception(exception_id, kind, spine_ref, fte_impact, owner_role, state)`
- `Decision(decision_id, spine_ref, owner_role, sign_off, timestamp, rationale)`
- Person references, if any, are pseudonymised (`person_ref`); no names.

## 7. Rules

- Agents draft; named owners sign off. No autonomous commits.
- Blocking exceptions: unmatched join % above threshold (workshop-set,
  scaffold default 5%), stale extract, missing affordability extract
  (flag, not block, only if owner waives).
- Variance is reported matched vs unmatched with % — never netted away.
- All state transitions are append-only in the decision log.

## 8. Acceptance criteria (MVP gate evidence)

- Synthetic SAP + Oracle cycle runs end to end: load → reconcile → draft →
  review → sign-off, with planted mismatches appearing as exceptions.
- Brief shows provenance (source, extract date, owner) on every figure.
- A cycle with a blocking exception cannot reach SIGNED_OFF without waiver.
- Decision log entries exist for every commitment in the signed brief.
- Placeholder-affordability flag appears when that extract is absent.

## 9. Open workshop decisions

Join-key option confirmation; canonical account/skill mapping owners; month
grain (calendar vs fiscal); sign-off owners and review SLA/deputy; extract
owners and 8 Jan delivery commitment; exit-gate evidence definitions.

## 10. Scaffold

`../scaffold/phase3-pilot-support-rp-review.py` — stdlib-only synthetic demo:
builds a two-RP cycle with planted unmatched rows, drafts briefs, enforces
the sign-off gate, and prints the decision log. Run:
`python3 phase3-pilot-support-rp-review.py`

## Implementation status (synthetic module)

Implemented `backend/app/betty_phase3/phase3_pilot_support_rp_review.py` as deterministic pure-Python
(stdlib only): validate/quarantine, provenance figures, matched-vs-unmatched variance, ageing roles, placeholder flag, state machine (draft/in_review/signed_off/returned), blocking-exception waiver gate, append-only decision log. Synthetic data only; agents draft, named owners
(role titles in public code) sign off; no autonomous commits.

Verification: `python3 phase3_pilot_support_rp_review.py` run locally in scratch — exit 0, self-checks
in `__main__` passed. No CI run. Workshop/open decisions above remain open;
real-extract/MVP-gate evidence is not claimed.

### Checklist
- [x] Synthetic SAP + Oracle cycle end to end with planted mismatch as exception
- [x] Provenance (source, extract date, owner) on every brief figure
- [x] Blocking exception cannot reach SIGNED_OFF without owner waiver
- [x] Decision-log entry for the signed brief commitment
- [x] Placeholder-affordability flag when extract absent
- [ ] Workshop decisions in §9 confirmed
- [ ] Real pilot extracts / MVP gate evidence (29 Jan 2027)
