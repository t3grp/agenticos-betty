# Betty Phase 3 — knowledge-base ingestion workflow

Refs #387. Synthetic only, default-off (`BETTY_PHASE3_SYNTHETIC_ENABLED=1`),
`betty:view` gated. Agents draft, named owner roles sign off, nothing is
persisted or committed.

One-liner: upload any synthetic document and Betty extracts it, classifies
it against the talent spine, quarantines what does not join, and drafts the
executive brief, three reconciliations and exception report for owner
sign-off — committing nothing.

## Workflow

1. **Ingest** — `POST /api/v1/betty/phase3/kb-ingestion/ingest` (multipart,
   up to 10 files, 5 MB each, `data_classification=synthetic` required) or
   `GET /api/v1/betty/phase3/kb-ingestion/synthetic` for the planted-mismatch
   sample batch. Formats: csv, xlsx, pdf, docx, txt, json. pdf/docx text
   comes from the existing `DocumentText` reader (the chat-attachment /
   knowledge-base parser); tabular formats are parsed by
   `backend/app/betty_phase3/phase3_kb_ingestion.py` (openpyxl is already a
   backend dependency; no new dependencies). Uploads are read in memory and
   discarded after the answer.
2. **Classify** — column signature first (distinctive fields weighted),
   filename only as a tie-break: AP27, ATP, myScheduling, MMS, revenue, or
   unknown. Header aliases (`Account`, `Practice`, `Capability`, `Period`,
   `Ambition FTE`, …) map onto canonical spine fields; RP (`rp_sap` → SAP)
   and month (`Feb-27`, `2027/02`, `202702` → `2027-02`) are normalised.
3. **Map to the spine** — composite join key `rp + skill + month + account`
   with a deterministic surrogate `spine_line_id` (workshop join-key options
   A+B). Accounts named by AP27/MMS documents and skills named by ATP
   documents in the same batch become the known sets for unmatched checks,
   unless the caller supplies explicit `known_accounts` / `known_skills`
   (the tables' current spine).
4. **Validate and quarantine** — per row: missing join fields, invalid
   RP/month, stale `extract_date` (>35 days before `reference_date`),
   unmatched account/skill, duplicate primary keys, negative measures,
   invalid probability/status. Payroll/compensation/person-name columns
   refuse the whole document (field names only in the answer, values never
   echoed or logged). Unknown documents quarantine with an exception.
5. **Create draft artifacts** — executive brief, three reconciliations
   (revenue → official ATP, account ambition → RP line, capability/skill
   demand → RP line; matched/unmatched/variance/exceptions/owner each) and
   an exception report. Every artifact is `state=draft`,
   `sign_off_required=true`, `persisted=false`, `commits_nothing=true`,
   with provenance (source files, kinds recognised, reference date,
   placeholder flag). Missing revenue extract ⇒ affordability is a flagged
   placeholder in every artifact, never a silent real ratio.

## UI

`/apps/betty/phase3?tab=kbIngestion` — upload/status/artifact view in the
existing Phase 3 page style, i18n under `betty.phase3.kbIngestion`.
Backend default-off renders the unavailable state with no figures and no
fixture fallback; sign-off stays preview-only (disabled), as on every
Phase 3 panel.

## Not in this PR

No persistence of uploads, spine rows or artifacts as committed state; no
durable sign-off queue (that belongs on the workflow approvals surface); no
real/client data path — the synthetic declaration, `betty:view` gate and
default-off flag are the whole trust boundary until the workshop, extract,
AWS and security gates land.
