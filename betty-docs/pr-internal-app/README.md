# Batch 2 `/internal` Source Controls App

What: `scripts/betty_apps/internal_app.html`, the Source Controls panel for `/internal`, bound to the five
`internal` bindings in the FINAL #56 contract: `insight_cards`, `data_quality_by_source`, `world_requirements`,
`insight_provenance` and `source_freshness`.
Checks: `scripts/betty_apps/check_internal_app.mjs`.
Depends on: t3grp/agenticos-betty PR #56 (`kai/batch2-ddss-internal`) at `5f73bd77c2234d8e985acd5929104f33a715754b`
(manifest `betty_apps/batch2_bindings.json`, fixture `betty_apps/fixtures/batch2.json`). This PR does not add those files.
Status: partial parity. The five bindings above are bound. Source file names, finding payloads and the check
rationale are labelled pending on the page.

## Source route finding (Betty `a62994725d609342a580dde06ed108c5a2e61f61`, read-only)
- `/internal` is a dynamic route titled "Source Controls" (`components/betty/data/dashboard-routes.ts:109-112`).
- Its data comes from `fetchInternalContext(country, sector)` (`lib/betty/dashboard-modules.ts:1232`). `sector` is ignored, so the page has a country control and no sector control.
- Parity doc `betty-docs/betty-dashboard-parity.md:49`: Batch 2, gated; "no admin gate found in route code". This page is read-only and has no write controls.
- No dedicated renderer component for `/internal` was found under `components/betty/modules` in the pinned clone.

## Semantics (mirrored from the source)
- Country: `SG` or `SEA` only. Insight cards, evidence links and requirements use `country_scope` = selected country OR `'SEA'`, so SG shows SG and SEA rows and SEA shows SEA rows only. Other countries show "unsupported".
- Insight cards: sorted `severity_score` desc, then `headline` asc, top 8. Postgres `DESC` puts NULLs first, and the page does the same. A NULL severity shows "Not measured"; 0 shows 0.
- Evidence links (`insight_provenance`): one row per approved link, ordered by `card_rank` then `link_seq`. Rows with the same `link_order` stay separate and both show. A card with no link is one row with `has_link` false and null link fields: "No link recorded", no path invented. `source_resolved` false shows "Source not found". Not limited to the top 8 cards.
- Agent answers: the four source questions, with the source fallbacks, built from the top card and the first requirement. Q4 shows `why_paths` joined with "; ".
- Requirements: the selected country first, then SEA; `priority_level` asc, `skill_name` asc; top 6.
- Data quality: source-wide, all rows, same for SG and SEA. A NULL count shows "Not measured"; 0 shows 0.
- Source freshness: source-wide. `latest_snapshot_date` and `latest_ingested_at` are shown as recorded. A NULL date shows "Not recorded". The page never uses the current time.
- Any binding that is not `ok`, is truncated, is at 1,000 rows, is missing, or has a malformed row shows an error. No partial table.

## Not mirrored or not verified
- `businessText` phrase rewrites in `buildInsights` are not mirrored. Card text is shown as the source row gives it.
- `buildDataQuality` detail (`"<n> records; <n> quality signals"` with the Singapore suffix via `singaporeDataLabel`) is not shown. `src/contracts/country` is absent from the pinned clone, so that function is unverified.
- Source file names, finding payloads and check rationale are not bound in #56. They show as pending on the page.

## Accessibility and wide tables
- Each of the five tables sits in a wrapper with `overflow-x: auto`, `tabindex="0"`, `role="region"` and an `aria-label`. A wide table scrolls inside its wrapper by touch, trackpad or keyboard. Nothing is clipped with `overflow: hidden`.
- The check covers the static markup and CSS only. Keyboard and touch scrolling were not exercised in a running browser (see Not run).

## Checks run
- `devbox node scripts/betty_apps/check_internal_app.mjs .contract-5f73bd77` → `internal app checks passed` against the FINAL contract (contract copied into an untracked, excluded folder).
- Covered: the page binds exactly the five `internal` bindings, with table, fields, filters, sort and limit matching the manifest; SG and SEA scope; severity desc then headline asc; top 8 with count; NULL severity first; zero kept; NULL counts kept; empty bindings give the fallbacks; missing why path; duplicate `link_order` with two links both visible in `link_seq` order; no-link row; unresolved source; real and null timestamps; error, missing, truncated and malformed inputs rejected; unsupported country; refresh replaces the result; wrapper focusability and labels; no `overflow: hidden` on content; no form, network write or clock use.
- Mutation check (run through devbox, not committed): ten broken copies (severity order flipped; link_order sort instead of link_seq; duplicate link_order dropped; null timestamp replaced by the clock; fake why path; wrapper `overflow: hidden`; wrapper not focusable; requirements SEA first; no-link labelled as a source; unresolved source labelled found). All ten fail the checker.
- Fixture screenshots: headless Chromium, `--screenshot` on `file://`, synthetic FINAL fixture, 1440 and 390, SG and SEA. Files in `betty-docs/pr-internal-app/screenshots/`. The preview is built with `betty-docs/pr-internal-app/make_preview.mjs` on the host (a static file build, not the running App).

## Not run
- Keyboard and touch scrolling of the wide tables: not run. Headless `--screenshot` cannot drive focus or scroll. The 390 captures show containment; the scroll region is proven by the static markup check only.
- Mounted-browser captures and live data: not run. Headless captures only.
- Real Betty data at the stable #56 SHA: not run. The fixture is synthetic.
- Interaction recording: not required (Ada, 10 Nov: fixture screenshots suffice for App renderers).
- Live import into BettyOS, deploy, publish, global nav: not run; none are in scope.

## Rollback
Delete `scripts/betty_apps/internal_app.html`, `scripts/betty_apps/check_internal_app.mjs` and `betty-docs/pr-internal-app/`. Nothing else depends on them.
