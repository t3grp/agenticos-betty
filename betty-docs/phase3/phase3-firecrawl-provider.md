# Betty Phase 3 - Firecrawl provider

One-liner: Firecrawl provider behind market-intelligence registry, BEE retained, default-off.

- BEE (Scrapling/Patchright/Playwright) unchanged for six job sources; blocker there is terms/robots, not rendering.
- Firecrawl optional for public market/company/ATS/KB URL ingestion only.
- Per-source terms + robots gate before real load; LinkedIn/Indeed/Glassdoor/JobStreet/SEEK/Glints barred for Firecrawl, use BEE or official feeds.
- Public data only: no client/person/payroll/compensation data to Firecrawl cloud (US residency, zero-retention Enterprise-only).
- Default-off: `BETTY_PHASE3_FIRECRAWL_ENABLED=1` plus `FIRECRAWL_API_KEY` from secure store/env only, never in code/chat.
- Provenance + tier confidence on every result; synthetic stand-in when disabled.
- Agents draft; named owners sign off; no autonomous commits.

Checklist:
- [x] Provider interface + BEE/Firecrawl kinds
- [x] Terms/robots gate + blocked job hosts
- [x] Public-data-only + forbidden-field refusal
- [x] Default-off env gate, synthetic tests pass locally
- [ ] Live key via secure store, pilot on cleared public sources
- [ ] Signed-in UI, UAT, security review

Update (integrations surface): live call wired (`scrape_live`, Firecrawl
v2 scrape, URL only, vendor text never echoed), routes
`GET /api/v1/betty/phase3/firecrawl/status` and
`POST /api/v1/betty/phase3/firecrawl/scrape`, Integrations tab in
BettyOS. Still default-off; live key/call in BettyOS unverified until
the deployment key + flag and a cleared public-source pilot. See
`phase3-integrations.md`.
