# Betty Phase 3 — Deployment on AWS

Status: draft spec, synthetic data only. Safe for a public repo: no client
names, people, accounts, credentials, or production identifiers. All examples
use fictional accounts (`acct_alpha`), skills (`skill_sap_abap`), and RPs
(`rp_sap`, `rp_oracle`) as pilot labels from the prep note.

## Purpose
Deploy the Phase 3 talent-spine services (ingest, reconciliation, routing,
briefs) on AWS with a repeatable staging → production path, an approved
landing zone for monthly extracts, and auditability for every figure.

## Scope
In: landing zone, extract validation/quarantine, spine store, job runner,
secrets handling, observability, backup/rollback, environment parity.
Out: source-system connectors (optional later), payroll/compensation data
(excluded by design), autonomous headcount/budget/hire commitments.

## Architecture (reference, provider-neutral names)
- Landing zone: versioned object storage, one prefix per extract/cycle:
  `betty_<extract>_<yyyymmdd>.csv` (CSV/Parquet, UTF-8, header row).
  Write-only ingest identity; no public access; encryption at rest/in transit.
- Validation job: schema + primary-key + domain checks (see below).
  Reject whole file vs quarantine row, never silently coerce.
- Spine store: relational store holding the record set from the prep note —
  account ambition, ambition line, ATP line, affordable line, open role,
  booked reinventor (pseudonymised `person_ref` only), decision log.
  Every row: `source_system`, `extract_date`, `owner`, `source_file`,
  `load_timestamp`, `row_hash`, plus surrogate `spine_line_id` (Option B)
  alongside the Option A composite key (`rp+skill_id+month[+account_id]`).
- Compute: containerised jobs (ingest, reconcile, route, brief) run on a
  schedule; monthly for MVP, daily only if Channel Routing cadence is
  approved. No long-lived credentials in images or repo.
- Secrets: cloud secret manager / IAM roles only; rotation documented;
  CI uses OIDC federation, no static keys in the repo.
- Observability: structured logs with `load_id`/`spine_line_id`, metrics for
  rows received/accepted/quarantined, unmatched join %, variance vs prior
  cycle; alerts on rejected files and stale extracts (>35 days monthly).

## Environments and release gates
1. Staging first, always: deploy, load synthetic harness, run reconciliations,
   verify signed-in/user view, then production with the same artifact digest.
2. Immutable artifacts (digest-pinned); rollback = previous digest + spine
   snapshot restore rehearsed in staging before first production load.
3. Backup gate: unverified backup refuses the switch. Restore drill evidence
   attached to the release record.
4. Production changes need a named approver; agents draft, owners sign off.

## Extract contract (summary; prep note §4 is source of truth)
AP27 account plans, ATP lines, myScheduling open roles, MMS pipeline,
revenue/affordability. Validation: required columns present, primary keys
unique, `rp` in pilot set, valid month, non-negative FTE/revenue,
probability 0–1, status in {open, filled, cancelled}, no person names.

## Security / data rules
- Pseudonymised person refs only; no payroll/comp fields accepted — reject
  files containing denylisted columns.
- Least-privilege IAM per job; landing zone, spine, and brief output are
  separate buckets/prefixes with separate policies.
- Audit: decision log entries (owner, sign-off, timestamp, rationale) are
  append-only; provenance retained per spine record.

## Acceptance evidence
- Synthetic load report: received/accepted/quarantined, planted-mismatch
  exceptions listed with owners.
- Staging deploy of digest X, health + user-view check, production deploy of
  same digest, rollback drill record.
- No secrets in repo scan; IAM policy review checklist signed.

## Open decisions (workshop)
Region/data-residency, retention period, daily extract vs connector for
February routing, canonical account/skill mapping owners, month grain
(calendar vs fiscal).

## Scaffold
`../scaffold/phase3-deployment-aws.py` — synthetic landing-zone layout,
file-name/column validation, reject-vs-quarantine decisions, release-gate
checklist evaluation. No cloud calls; plug real clients behind the TODOs.

## Implementation status (2026-12-17)

Implemented `backend/app/betty_phase3/phase3_deployment_aws.py` as real pure-Python
(standard library only, synthetic data only, no cloud/network calls):
Landing-zone/output key validation, reject-vs-quarantine extract validation (denylisted/payroll columns, duplicate PK, missing columns, empty/bad filename, invalid month/status/probability, negative/non-numeric, stale >35d), provenance spine records (Option A composite + Option B surrogate + row hash), secret-pattern scan, IAM checklist gaps, digest-pinned release gates (unverified backup / digest mismatch block promotion), append-only decision log.

Agents draft; named owners sign off. No autonomous headcount/budget/hire
commitments. No client/private data, secrets, or personal names.

Verification: `python3 backend/app/betty_phase3/phase3_deployment_aws.py` run locally in
scratch (not in a repo clone) — exit 0, self-check assertions pass,
prints `OK`. No CI/tests run (per instructions); no deploy.

### Checklist
- [x] Synthetic load report with received/accepted/quarantined + owners (pure-Python)
- [x] Release-gate evaluation incl. backup + same-digest blockers
- [x] No-secrets scan + IAM checklist evaluation functions
- [ ] Staging deploy of real digest + user-view check + rollback drill on AWS (needs cloud account/owner)
- [ ] IAM policy review signed by owner
