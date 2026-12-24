# Betty Phase 3 — Connectors Security Pack

Status: draft spec. Public-repo safe: synthetic examples only, no client data, no secrets, no real person names.

## Purpose
Security contract for every data route into the talent spine, whether file extract (MVP) or connector (optional, e.g. daily myScheduling for Feb Channel Routing). Same schema, validation, and provenance rules either way — a connector must not become a weaker path.

## Inventory (pilot SAP/Oracle, monthly MVP cadence)
| Route | Fields (contract) | Primary key | Owner role |
|---|---|---|---|
| AP27 account plans | account_id, account_name, rp, cg_lead, month, ap27_revenue, ambition_headcount, strategic_initiative_flag, extract_date | account_id+rp+month | CG Lead |
| ATP lines | atp_line_id, rp, skill_id, skill_name, month, atp_fte, official_submission_flag, submission_date, extract_date | atp_line_id | TP&O |
| myScheduling open roles | role_id, account_id, rp, skill_id, level, location, channel, open_date, ageing_days, status, extract_date | role_id | RP |
| MMS pipeline | opportunity_id, account_id, rp, stage, expected_revenue, expected_start_month, probability, extract_date | opportunity_id | CG Lead |
| Revenue/affordability | rp, month, revenue, revenue_growth_rate, headcount_baseline, extract_date | rp+month | TSC/Finance |

## Security requirements (all routes)
- Transport: approved landing zone or authenticated connector only; TLS in transit; encryption at rest; no email/chat transfer.
- AuthN/Z: least-privilege service identity per route, read-only, scoped to pilot RPs; human access by role; quarterly access review.
- Secrets: vault-held, referenced by name only; never in repo, config files, logs, or this pack; rotation procedure documented.
- Schema contract: CSV/Parquet UTF-8 + header, or connector payload matching table above; filename `betty_<extract>_<yyyymmdd>.csv` for files.
- Forbidden fields: payroll, compensation, salary, person name/email — presence rejects the load (see `phase3-security-review.md` SEC-01/02).
- Validation: reject file on missing columns/duplicate PK/invalid rp/month; quarantine row on unmatched account/skill, negative FTE/revenue, probability outside 0–1, ageing <0, stale extract >35 days (monthly).
- Provenance per record: source system, extract date, owner role, load timestamp, row hash.
- Audit: every load emits rows received/accepted/quarantined, unmatched join %, variance vs prior cycle; connector calls logged without payload secrets.
- Rate/volume: connector polling at agreed cadence only (monthly MVP; daily only if Feb decision approves); backoff on throttling, no retry storms.

## Connector addendum (if approved)
Decision needed at workshop: daily extract vs optional myScheduling connector. If connector: sandbox test on synthetic data first, scope/token review in security pack, kill switch (disable route, fall back to file extract), vendor/sub-processor note, cost approval recorded in decision log.

## Acceptance
- [x] Each route passes scaffold schema/forbidden-field checks on synthetic payloads.
- [ ] Access list + secret references reviewed; no secret values anywhere in pack.
- [x] Kill switch / fallback to file extract demonstrated.
- [x] Exception report generated for a planted-mismatch synthetic load.

## Scaffold
`scaffold/phase3-connectors-security-pack.py` — route registry + synthetic payload validator; emits per-route verdict JSON.

## Implementation status (synthetic, draft PR)

Implemented `backend/app/betty_phase3/phase3_connectors_security_pack.py` (stdlib only):
all five routes (ap27, atp, myscheduling, mms, revenue) with required fields, primary keys,
owner roles, cadence and vault-reference-only secret refs; validation rejects forbidden
fields, missing columns, duplicate PKs, invalid rp/month/dates and bad filenames, and
quarantines unmatched account/skill, negative/non-numeric measures, probability outside
0-1 and stale/future extracts. Each verdict reports rows received/accepted/quarantined,
unmatched join % and row hashes. Kill switch: a disabled route or unapproved connector
falls back to `file_extract` under the same contract.

Verification (local, synthetic only; no CI): `python3 phase3_connectors_security_pack.py`
exit 0 — all five clean synthetic routes ACCEPT; planted MMS duplicate-PK REJECT with
probability quarantine; forbidden-field ATP payload REJECT; stale revenue
ACCEPT_WITH_QUARANTINE (0 accepted); kill-switch fallback and raw-secret-ref rejection pass.
Unticked above: real access-list/secret-reference review remains a human task.

## Offline connector imports (#387, lines 32–34)

The existing synthetic security-pack preview includes `offline_imports`.
It reads three in-memory feeds, checks the connector contract and passes the
complete snapshot through the talent spine loader. It returns a status,
received and quarantine counts, and hashes of accepted rows only when the
whole snapshot reconciles. The validation endpoint remains a preview.
Its `connector_approved` field cannot select a reader or enable a connection.

| Feed | Source control in addition to row count |
|---|---|
| myScheduling | Role count after unique role ID checks |
| MMS | Sum of expected revenue |
| ATP | Sum of FTE across all submitted and draft lines |

`phase3_connector_feeds.read_snapshot` takes a read-only page function and
independent snapshot, row and total controls. The page format is internal.
Each page must identify the requested route and snapshot and supply canonical
fields from the table above. The reader stops on an empty page, repeated
cursor, changed snapshot or excess rows. At most 500 rows are accepted per
snapshot. A disabled route requests a file extract without reading a page.
Quarantines, late read failures, duplicate keys and mismatched controls
release no partial results. No records are stored.

Live acceptance remains open for each source. It needs an approved supplier
contract and transport, security clearance and a reconciled authorized import.
The offline preview does not contact providers or schedule a job.
