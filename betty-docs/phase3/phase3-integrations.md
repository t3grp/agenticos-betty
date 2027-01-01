# Betty Phase 3 - integrations status (Bedrock, Firecrawl, KB, BEE)

One surface, honest states: `GET /api/v1/betty/phase3/integrations/status`
(answered while disabled, `betty:view` only) and the Integrations tab on
`/apps/betty/phase3` (`GET .../integrations/synthetic`, synthetic gate).
Configuration shape only - no organization ids, profile labels, models or
key values - and no live claim is made from configuration alone.

## Bedrock (drafting seam)

- Code: `POST .../bedrock/draft`, `GET .../bedrock/status`; default-off
  (`BETTY_PHASE3_BEDROCK_ENABLED`), pinned to one organization, ambient
  AWS identity via the existing model-profile machinery, labelled
  synthetic fallback for every missing piece. See
  `betty-docs/betty-phase3-bedrock.md`.
- Live profile: **unverified**. Exact ask: signed-in Betty workspace
  check (profile label/model in Settings, deployment env names set,
  synthetic draft returning `mode: "bedrock"` with provenance).

## Firecrawl (public-data provider)

- Code: provider live call (`POST https://api.firecrawl.dev/v2/scrape`,
  Bearer key from `FIRECRAWL_API_KEY`, URL only sent), routes
  `GET .../firecrawl/status` and `POST .../firecrawl/scrape`.
- Default-off: `BETTY_PHASE3_FIRECRAWL_ENABLED=1` plus the key in the
  deployment secure store. Disabled/unkeyed or vendor failure answers
  the labelled synthetic stand-in; vendor text is never echoed.
- Terms gate before any live call: cleared terms, robots allowed, https
  only, and LinkedIn/Indeed/Glassdoor/JobStreet/SEEK/Glints (including
  subdomains) barred. Public data only - no client/person/payroll/
  compensation data to Firecrawl cloud.
- Live call: **unverified** in BettyOS. Exact ask: deployment key +
  flag, plan/credits confirmed by the account owner, then one cleared
  public-source pilot.

## KB ingestion (pdf/docx)

- Code: `POST .../kb-ingestion/ingest` for csv/xlsx/pdf/docx/txt/json;
  pdf/docx text via the existing `DocumentText` reader (PyMuPDF /
  python-docx), then classify, spine-map, quarantine, draft artifacts.
- Synthetic pdf/docx E2E tests generate real documents in-test and go
  through the multipart route (`test_betty_phase3_integrations.py`).
- Live: **unverified** signed-in. Exact ask: synthetic pdf/docx upload
  on the KB ingestion tab with screenshot.

## BEE (workflow registry/status)

- Code in this repo: `bee-intake-promote` graph (twice-daily schedule,
  Asia/Singapore), each tick collecting through `bee.collect`,
  fail-closed ticks, pointer advance last. Status:
  `GET .../bee/status`.
- State: **not running by default** (`BETTY_BEE_WORKFLOWS_ENABLED` +
  `BETTY_BEE_ORGANIZATION_ID` pin required); running in deployed
  BettyOS is unverified from configuration alone.
- MyCareersFuture is counted weekly by `bee.collect_job_ads` (owner
  decision, 1 Jan 2027, #515: terms risk accepted). Counts and pay ranges
  only, never an ad; `BETTY_JOB_ADS_ENABLED=0` switches it off.
- Six job sources (LinkedIn, Indeed, Glassdoor, JobStreet, SEEK,
  Glints) are `refused_terms_robots`: official feed or licence only,
  no scraping bypass and no Firecrawl route-around.
- Exact ask: provision/publish in the pinned Betty organization, stage
  a synthetic payload, prove pointer advance and the fail-closed tick;
  per-source feed/licence decision for the six refused sources.
