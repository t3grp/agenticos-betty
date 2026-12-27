# Betty Phase 3 — Security Review

Status: draft spec. Public-repo safe: synthetic examples only, no client data, no secrets, no real person names.

## Purpose
Independent security review gate before pilot extracts (SAP/Oracle) or production UAT. Proves the talent spine cannot leak payroll/compensation or identifiable person data, and agents cannot autonomously commit headcount, budget, or hires.

Context: extracts due Fri 8 Jan 2027; MVP gate Fri 29 Jan 2027. Join key: Option A composite (`rp+skill_id+month[+account_id]`) for MVP, Option B surrogate `spine_line_id` stored from day one.

## Scope
In: extract landing zone, spine entities (account ambition, ambition/ATP/affordable lines, open role, booked reinventor, decision log), canonical account/skill mapping tables, agent draft/sign-off flow, provenance.
Out: payroll/compensation systems, source-system internal security, penetration test of third-party platforms (track separately if commissioned).

## Controls to verify
| ID | Control | Evidence |
|---|---|---|
| SEC-01 | Forbidden fields absent: payroll, compensation, salary, person name/email | Schema scan of every extract; reject file on hit |
| SEC-02 | Person refs pseudonymised (`person_ref` only, irreversible in spine) | Synthetic booked-reinventor rows; no reverse lookup table in repo/app |
| SEC-03 | Every figure carries `source_system`, `extract_date`, `owner` | Provenance completeness check = 100% |
| SEC-04 | Agents draft only; named role owner signs off commitments | Decision log entry required before commitment state change |
| SEC-05 | Least-privilege landing zone; extracts only via approved zone, filename `betty_<extract>_<yyyymmdd>.csv` | Access list by role; no email/chat transfer |
| SEC-06 | Reject/quarantine: missing columns, duplicate PKs, invalid `rp`/`month` reject file; unmatched account/skill, negative FTE/revenue, extract >35 days stale quarantine row | Exception report per load |
| SEC-07 | Mapping tables versioned, owner = TP&O role, changes audited | Version + change log in spine |
| SEC-08 | Secrets never in repo/logs; vault references only | Repo secret scan clean; log sample redacted |
| SEC-09 | Row hash + load timestamp per spine record (tamper evidence) | Hash recomputation on synthetic load |
| SEC-10 | Affordability placeholder flag when revenue/affordability extract missing | Brief shows explicit placeholder warning |

## Review process
1. Threat-model workshop: assets, actors by role, trust boundaries (landing zone → spine → agents → briefs).
2. Automated checks (scaffold) on synthetic harness with planted mismatches/forbidden fields.
3. Manual review: sign-off flow, mapping ownership, access list, retention/deletion rule.
4. Findings register: severity (critical/high/medium/low), owner role, due date, retest evidence.
5. Gate: no critical/high open at MVP gate; mediums need accepted-risk sign-off in decision log.

## Acceptance
- [x] Scaffold checks pass on clean synthetic set, fail loudly on planted violations.
- [x] Findings register empty of critical/high, or gate = HOLD.
- [ ] Sign-off owners confirmed by role: RPs (buy), Engine leads (build), TSC/Finance (affordability), CG Leads, Scouts/Connectors.
- [ ] Retention, deletion, and incident contacts documented (roles, not personal data).

## Open decisions
Canonical account list + skill taxonomy source; month grain (calendar vs fiscal); retention period; whether an external pen test is in scope/budget.

## Scaffold
`scaffold/phase3-security-review.py` — stdlib-only checker over synthetic records; emits findings JSON.

## Implementation status (synthetic, draft PR)

Implemented `backend/app/betty_phase3/phase3_security_review.py` (stdlib only):
SEC-01..SEC-10 checks with reject/quarantine/block/warn dispositions, forbidden-field and
email-like-value rejection, pseudonymised `person_ref` validation, provenance, draft-only
sign-off enforcement, landing-zone filename, missing-column/duplicate-composite-key/invalid
rp/month rejection, unmatched/negative/stale quarantine, mapping version/owner, secret-value
scan (vault references pass), row-hash tamper evidence, affordability placeholder, and a gate
that HOLDs on critical/high or unaccepted medium findings. Sign-off owners are roles only.

Verification (local, synthetic only; no CI): `python3 phase3_security_review.py` exit 0 —
clean set gate PASS with zero findings; planted set gate HOLD firing SEC-01/04/05/06/09/10;
medium-only gate requires explicit accepted-risk; secret scan and hash-tamper checks pass.
Unticked above: real sign-off owner confirmation and retention/incident documentation remain
human decisions; no real extracts were reviewed.
