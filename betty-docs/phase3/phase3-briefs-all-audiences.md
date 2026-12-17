# Betty Phase 3 — Briefs for All Audiences

Status: draft spec, synthetic data only. Safe for a public repo: fictional
accounts/skills, audience role titles instead of people, no client data.

## Purpose
One spine, many briefs: generate audience-specific briefs from the same
reconciled talent-spine figures so every audience sees consistent numbers,
with provenance, variance, and sign-off status — never hand-edited totals.

## Audiences and brief contents
| Audience (role) | Decisions they own | Brief must show |
|---|---|---|
| RP leads (buy) | External hire commitments | Demand vs ATP by skill/month, channel mix, unrouted roles, ageing |
| Engine leads (build) | Reskilling/build commitments | Reskill pipeline, ramp capacity, bench vs demand, compliance % |
| TSC / Finance | Affordability | Revenue, growth, cap (~1/3 growth placeholder until real extract), headroom, breaches |
| CG leads | Account ambition | Ambition vs fulfilled per account, strategic flags, exceptions |
| Scouts / Connectors | Sourcing actions | Open roles by skill/location, ageing bands, next actions |
| Planning lead | Spine integrity | Join match %, quarantine, mapping-table changes, rule-set version |

## Brief contract
- Generated from spine + reconciliation + routing outputs only; template
  version and rule-set version cited in the footer.
- Every figure: value, source system, extract date, owner. Placeholder
  affordability ratios flagged in every brief until the Finance-owned
  revenue extract lands.
- Variance section: matched/unmatched totals, variance %, top exceptions
  with owners (from the three reconciliations).
- Decision section: pending sign-offs (owner role, due date), decision-log
  entries since last brief (owner, sign-off, timestamp, rationale).
- No person names, no payroll/comp data; booked reinventors appear only as
  aggregate counts by source channel.
- Formats: Markdown canonical; PDF/slides are renders of the same Markdown,
  never separate sources of truth.

## Generation flow
1. Load cycle extracts → validate/quarantine → spine snapshot (immutable
   per cycle, `load_id`).
2. Run reconciliations + routing on that snapshot.
3. Render one brief per audience from shared computed facts; cross-brief
   consistency check: shared totals must be identical across audiences.
4. Owners review/sign off in decision log; briefs marked `draft` until the
   relevant sign-offs land, then `issued` with timestamp.

## Guardrails
Agents draft briefs; named owners sign off commitments. A brief never
commits headcount, budget, or hires. Stale extract (>35 days monthly) or
unmatched join % above tolerance adds a visible warning banner, not a
footnote.

## Acceptance evidence
Synthetic cycle: all six briefs generated from one snapshot, shared totals
match across briefs, planted variance/exceptions appear with owners,
placeholder-affordability flag present, draft→issued transition logged.

## Scaffold
`../scaffold/phase3-briefs-all-audiences.py` — synthetic spine facts, shared
totals, per-audience Markdown rendering, cross-brief consistency check.
Standard library only.

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_briefs_all_audiences.py` as real pure-Python
(standard library only, synthetic data only, no cloud/network calls):
Validated shared SpineFacts snapshot, six audience Markdown briefs from one snapshot, per-figure provenance (source/extract date/owner), placeholder-affordability + stale (>35d) + unmatched-join warning banners in every brief, variance/exceptions (top by |delta|, with owners), pending sign-offs + decision-log section, booked-by-channel aggregates only, denylisted-content guard, cross-brief consistency check (tamper/missing detection), draft->issued transition blocked until sign-offs recorded and logged.

Agents draft; named owners sign off. No autonomous headcount/budget/hire
commitments. No client/private data, secrets, or personal names.

Verification: `python3 backend/app/betty_phase3/phase3_briefs_all_audiences.py` run locally in
scratch (not in a repo clone) — exit 0, self-check assertions pass,
prints `OK`. No CI/tests run (per instructions); no deploy.

### Checklist
- [x] Synthetic cycle: all six briefs from one snapshot, shared totals match
- [x] Planted variance/exception with owner + placeholder flag in every brief
- [x] Draft->issued transition gated on sign-offs and logged
- [ ] Real cycle briefs + owner sign-offs at MVP gate
