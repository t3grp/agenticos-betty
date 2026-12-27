# Betty Phase 3 — Quarterly 5B Execution Views

Status: implemented synthetic module + draft spec; workshop decisions below remain open. Public-repo safe: synthetic data only, no client,
account, or person data. Source spine: `betty-phase3-t3-prep-join-key-extract-spec.md`.

## Purpose
Turn the monthly talent spine into a quarterly execution view: for each RP and
skill, how much demand was planned per fulfilment channel ("5B"), how much was
committed in ATP, how much became open roles, and how much was booked — with
variance and ageing visible before quarter-end, not after.

## Scope / non-goals
- In: quarterly rollups, planned-vs-actual by channel, funnel conversion,
  variance/exception lists, as-of snapshots, CSV/JSON export of a view.
- Out: forecasting, autonomous channel assignment, headcount/budget commits,
  payroll/compensation (excluded per prep), person-level reporting
  (pseudonymised refs only, never rendered in views).

## Channel taxonomy (open decision)
The five channel labels are **configuration, not code**. Scaffold defaults are
synthetic placeholders (`build`, `buy`, `borrow`, `bot`, `bridge`) and must be
replaced by the canonical 5B taxonomy confirmed at the January workshop.
Unknown channel values are quarantined, never silently bucketed.

## Inputs (from prep spine)
- Ambition line: `account_id, rp, skill_id, month, demand_fte, delivery_mix`
- ATP line: `rp, skill_id, month, atp_fte, official_submission_flag`
- Open role: `role_id, account_id, rp, skill_id, channel, ageing_days, status`
- Booked reinventor: `role_id, source_channel, start_date` (person_ref dropped)
- Join keys: Option A composite (`rp+skill_id+month`, roles add `account_id`),
  surrogate `spine_line_id` stored from day one (Option B).

## Model
- Quarter = calendar quarter of `month` unless workshop chooses fiscal grain;
  grain is a config flag (`quarter_grain: calendar|fiscal`, fiscal offset months).
- One view row per `quarter × rp × skill_id × channel`:
  `planned_fte` (ambition, split by delivery_mix), `atp_fte` (official only),
  `open_roles`, `booked_fte`, `variance_fte = booked - planned`,
  `variance_pct`, `median_ageing_days`, `unmatched_fte`.
- Funnel per `quarter × rp`: demand → ATP → open → booked, with step
  conversion ratios; a step >100% is flagged, not clamped.
- Every row carries `source_extract_date`, `as_of`, and `owner_role`.

## Rules
1. Only `official_submission_flag = true` ATP lines count as committed;
   draft ATP shown in a separate column, never merged.
2. `delivery_mix` must sum to 1.0 ±0.001 per ambition line or the line is
   quarantined and counted in `unmatched_fte`.
3. Cancelled roles excluded from open/booked; filled roles count as booked
   only with a booked record or `status=filled` (workshop to confirm which).
4. Variance thresholds (config): |variance_pct| > 15% amber, > 30% red;
   ageing > 60 days listed as stale-role exception with owner.
5. Views are read-only over a signed-off or explicitly-labelled draft
   snapshot; a view never mutates spine records.
6. Small-cell suppression: rows aggregating < 3 roles show FTE only, no
   role-level drill-down (privacy guard for pseudonymised data).

## Outputs
- `quarterly_5b_view(quarter, rp=None)` → rows above, sorted variance desc.
- `funnel(quarter, rp)` → step totals + conversion + flags.
- `exceptions(quarter)` → quarantined lines, stale roles, >100% funnel steps,
  each with `owner_role` and reason code.
- Export: JSON/CSV with provenance header (extract dates, as_of, grain).

## Acceptance criteria
- Synthetic fixture: known planned/ATP/open/booked totals reconcile exactly;
  planted delivery_mix and unknown-channel rows land in exceptions.
- Quarter rollup of 3 months equals sum of monthly views (no double count).
- Draft ATP never inflates committed totals (test).
- Re-running on same snapshot is byte-identical (deterministic ordering).

## Workshop decisions
- [ ] Canonical 5B channel labels + owner per channel
- [ ] Calendar vs fiscal quarter grain
- [ ] Booked definition (booked record vs filled status)
- [ ] Variance/ageing thresholds and exception owners

## Implementation status

Module: `backend/app/betty_phase3/phase3_quarterly_5b_execution_views.py` (pure Python, stdlib only, synthetic
data only; no client/private data, secrets, or personal names). Agents draft;
named owners sign off -- no autonomous commits. Channel/threshold/taxonomy
values remain configuration pending the workshop decisions above, which are
intentionally left unticked.

- [x] Quarterly rollup per quarter x RP x skill x channel with planned/official-ATP/draft-ATP/open/booked/variance/median-ageing/unmatched FTE, variance bands, small-cell suppression, provenance fields
- [x] Bad delivery_mix and unknown channels quarantined to exceptions with owner_role + reason codes; stale roles flagged
- [x] Funnel demand->official ATP->open->booked with >100% steps flagged, not clamped
- [x] Deterministic JSON/CSV export with provenance header; quarter == sum of monthly slices; byte-identical re-run asserted in __main__
- [x] Verification: `python3 backend/app/betty_phase3/phase3_quarterly_5b_execution_views.py` run locally,
  synthetic self-checks in `__main__` pass (`OK`). No CI run.
- [ ] Workshop decisions above (owners/thresholds/taxonomy) -- still open.
- [ ] Real-extract / signed-in-view verification -- not done; synthetic only.
