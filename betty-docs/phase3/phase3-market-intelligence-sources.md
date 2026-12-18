# Betty Phase 3 — Market Intelligence Sources

Status: synthetic implementation + self-checks; draft PR, not merged/deployed. Public repo `t3grp/agenticos-betty`: synthetic data only, no client data, no secrets, no credentials/API keys in code, fixtures, or logs.
Source: `betty-phase3-t3-prep-join-key-extract-spec.md` (17 Dec 2026), §7 sample-data harness (Market Intelligence built/tested on synthetic extracts before real extracts land).
Scaffold: `../scaffold/phase3-market-intelligence-sources.py` (load by path; hyphenated filename).

## Scope
- In: source registry for market signals feeding Talent Planning/Affordability briefs — each source declared with owner, cadence, licence/terms status, fields, join keys (`rp`, `skill_id`, `month`), freshness SLA, confidence basis.
- In: signal ingestion contract (extract/file-based MVP), provenance (source, extract date, row hash), dedup, staleness quarantine, confidence scoring, citation of source + date on every figure in a brief.
- Out: scraping behind logins/paywalls, bypassing source terms, live paid connectors (separate optional scope), person-level data, payroll/compensation signals, autonomous commitments from signals.
- Agents draft; named owners sign off commitments. A market signal never by itself commits headcount/budget/hires.

## Inputs / outputs
- Input: registered source extracts matching declared schema; unregistered source or schema drift ⇒ reject file, do not best-effort parse.
- Signal record: `signal_id, source_id, rp, skill_id, month, metric, value, unit, extract_date, confidence, provenance`.
- Output: market-intelligence brief section (signal, value, source, extract date, confidence, staleness flag) + exception report (received/accepted/quarantined, unmatched `skill_id`/`rp` %, stale sources).

## Acceptance criteria
- [x] Every brief figure traceable to `source_id` + `extract_date`; no unattributed numbers.
- [x] Stale signal (older than source SLA) is flagged/quarantined, never presented as current.
- [x] Unmatched `skill_id`/`rp` quarantined with exception owner; taxonomy mapping table is versioned, owned by TP&O role.
- [x] Duplicate signals (same source/metric/rp/skill/month) deduped deterministically; conflicting values surfaced as exceptions, not averaged silently.
- [x] Confidence is explicit and rule-based (freshness, source tier, corroboration count), not a model-invented score.
- [x] Source terms/licence status recorded before first real load; `unknown` terms ⇒ synthetic-only, blocked from real briefs.
- [x] No secrets in repo: any future connector credential via approved secure store, never committed.

## Dependencies
- Workshop: which sources are in MVP scope, source owners, licence/terms confirmation, skill taxonomy source.
- Join key Option A composite + Option B surrogate IDs; canonical skill/RP mapping tables.
- Talent spine month grain; Orchestrator brief format so citations render consistently.
- Optional connectors are out of MVP scope unless separately approved/funded.

## Sign-off
- Source inclusion + terms: named source owner + TP&O role.
- Brief use in commitments: RP owners (buy) / Engine leads (build) per decision log; Market Intelligence itself signs off nothing.

## Gate
- MVP gate Fri 29 Jan 2027: at least the workshop-agreed MVP sources registered with terms + owners, synthetic harness green, and (where real extracts landed by Fri 8 Jan 2027) brief section produced from real data with provenance/staleness flags verified. Sources without terms clearance remain synthetic-only and are labelled as such at gate.

## Checklist
- [ ] Workshop: MVP source list, owners, cadence, terms status
- [x] Registry schema + signal schema frozen for MVP
- [x] Synthetic signals with planted stale/duplicate/unmatched/conflicting rows; harness green
- [x] Freshness SLA + confidence rules documented and testable
- [x] Brief citation format reviewed; no unattributed figures possible
- [x] Credential handling reviewed (none in repo; secure store only if connector approved later)
- [x] No client data/secrets/person-level data in repo, fixtures, or logs

## Implementation status (synthetic)

Implemented `phase3_market_intelligence_sources.py`: source registry validation, schema-drift/forbidden-field rejection, terms gate (unknown=synthetic-only, prohibited blocked), stale/unmatched/duplicate/conflicting quarantine with exception report + unmatched % + stale sources, rule-based confidence with corroboration counts, cited brief lines (source+extract+hash). Workshop MVP source list/owners/terms remain open.

Verification: `python3 backend/app/betty_phase3/phase3_market_intelligence_sources.py` run locally in scratch (code authored for this PR) — ALL CHECKS PASSED. No CI run. Synthetic data only; agents draft, named owners sign off; no autonomous commits.
