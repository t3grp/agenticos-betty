# Betty Phase 3 — Affordability

Status: draft spec + synthetic scaffold. Public repo `t3grp/agenticos-betty`: synthetic data only, no client data, no secrets, no payroll/compensation fields.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026), talent spine §1, extract spec §4–5.
Scaffold: `../scaffold/phase3-affordability.py` (note: hyphenated filename is a stub module; load by path, not `import`).

## Scope
- In: per RP × month affordable line from revenue / revenue-growth / headcount-baseline extract; affordability cap (~1/3 of revenue growth, exact ratio confirmed in rules sprint); comparison of ambition/ATP FTE vs affordable FTE; variance + exception list; placeholder-ratio flagging when revenue extract is missing/stale.
- In: reconciliation support — revenue → official ATP submission (matched/unmatched totals, variance %, exceptions with owner).
- Out: payroll/compensation, autonomous headcount/budget/hire commits, setting the cap ratio unilaterally, live connectors (extract-based MVP).
- Agents draft; named owners sign off commitments.

## Inputs / outputs
- Input extract: `rp, month, revenue, revenue_growth_rate, headcount_baseline, extract_date` (CSV/Parquet, UTF-8, `betty_<extract>_<yyyymmdd>.csv`, approved landing zone only, monthly MVP cadence).
- Spine entity: Affordable line `rp, month, revenue, revenue_growth, headcount_cap, affordable_fte`; every figure carries source system, extract date, owner.
- Output: affordability brief lines per RP × month (cap, affordable FTE, ambition/ATP FTE, headroom/shortfall, placeholder flag), exception report (rows received/accepted/quarantined, unmatched join %, variance vs prior cycle).

## Acceptance criteria
- [ ] Synthetic harness: planted mismatches (missing revenue, negative values, stale extract >35 days, unmatched RP/month) are quarantined/rejected per §5, never silently coerced.
- [ ] Missing revenue extract ⇒ every brief line carries explicit `placeholder` flag; no brief presents placeholder ratios as real.
- [ ] Cap math is deterministic and unit-testable: same inputs + same ratio ⇒ same affordable FTE; ratio is a named, versioned parameter, not a hard-coded magic number in logic.
- [ ] Headroom/shortfall vs ambition and vs official ATP submission shown separately; variance % computed on matched totals only, unmatched shown alongside.
- [ ] Provenance per record: source file, load timestamp, row hash.
- [ ] No payroll/comp fields accepted: extract with such columns is rejected, not stripped-and-loaded.

## Dependencies
- Revenue/affordability extract owner + delivery by Fri 8 Jan 2027; without it this agent is placeholder-only (highest-risk January MVP agent: no existing foundation).
- Rules sprint: cap ratio (~1/3 revenue growth), rounding, negative-growth handling, baseline definition.
- Join key: Option A composite (`rp + skill_id + month`, ambition adds `account_id`) with Option B surrogate `spine_line_id` stored from day one; canonical RP list for pilot.
- Talent spine + Orchestrator/Talent Planning outputs for ambition/ATP comparison.

## Sign-off
- Affordability figures/cap: TSC Lead + Finance (role titles; named individuals recorded in decision log, not in public repo).
- RP lines: RP owners (buy). Decision log entry per commitment: `decision_id, spine_ref, owner, sign_off, timestamp, rationale`.

## Gate
- MVP gate Fri 29 Jan 2027: agent runs on real pilot extracts (not only synthetic), brief produced with provenance + placeholder flags correct, TSC/Finance sign-off recorded. Placeholder-only at gate = gate not met, stated plainly.

## Checklist
- [ ] Workshop: cap ratio, baseline, month grain (calendar vs fiscal), RP list confirmed
- [ ] Extract owner + Fri 8 Jan commitment + landing zone confirmed
- [ ] Synthetic harness green incl. planted mismatches
- [ ] Validation: reject missing columns/dup keys/invalid month/RP; quarantine unmatched/negative/stale
- [ ] Brief template reviewed by TSC/Finance; placeholder flag wording approved
- [ ] Decision-log sign-off path tested end to end on synthetic data
- [ ] No client data/secrets/payroll fields in repo, fixtures, or logs
