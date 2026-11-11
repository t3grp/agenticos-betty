# Batch 2 `/internal` Source Controls App

What: `scripts/betty_apps/internal_app.html`, the Source Controls panel for `/internal`, bound to three #56 bindings:
`insight_cards`, `data_quality_by_source` and `world_requirements`.
Checks: `scripts/betty_apps/check_internal_app.mjs`.
Depends on: t3grp/agenticos-betty PR #56 (`kai/batch2-ddss-internal`) at `39935d8b76d7f36d364ef54da62d8e2778a47a86`
(manifest `betty_apps/batch2_bindings.json`, fixture `betty_apps/fixtures/batch2.json`). This PR does not add those files.
Kai will send a stable SHA for #56; this PR's check must be rerun against it before merge.
Status: partial parity. Only the three bindings above are bound. Source files, freshness, finding payloads and the check
rationale are labelled pending on the page.

## Source route finding (Betty `a62994725d609342a580dde06ed108c5a2e61f61`, read-only)
- `/internal` is a dynamic route titled "Source Controls" (`components/betty/data/dashboard-routes.ts:109-112`).
- Its data comes from `fetchInternalContext(country, sector)` (`lib/betty/dashboard-modules.ts:1232`). `sector` is ignored, so the page has a country control and no sector control.
- Parity doc `docs/betty-dashboard-parity.md:49`: Batch 2, gated; "no admin gate found in route code". This page is read-only and has no write controls.
- No dedicated renderer component for `/internal` was found under `components/betty/modules` in the pinned clone.

## Semantics (mirrored from the source)
- Country: `SG` or `SEA` only. Insight cards and requirements use `country_scope` = selected country OR `'SEA'`, so SG shows SG and SEA rows and SEA shows SEA rows only. Other countries show "unsupported".
- Insight cards: sorted `severity_score` desc, then `headline` asc, top 8. Postgres `DESC` puts NULLs first, and the page does the same. A NULL severity shows "Not measured"; 0 shows 0. The note says how many more cards are in scope.
- Agent answers: the four source questions, with the source fallbacks, built from the top card and the first requirement. Q4 shows `why_paths` joined with "; ".
- Requirements: the selected country first, then SEA; `priority_level` asc, `skill_name` asc; top 6.
- Data quality: source-wide, all rows, same for SG and SEA. A NULL count shows "Not measured"; 0 shows 0.
- Any binding that is not `ok`, is truncated, is at 1,000 rows, or has a malformed row shows an error. No partial table.

## Not mirrored or not verified
- `businessText` phrase rewrites in `buildInsights` are not mirrored. Card text is shown as the source row gives it.
- `buildDataQuality` detail (`"<n> records; <n> quality signals"` with the Singapore suffix via `singaporeDataLabel`) is not shown. `src/contracts/country` is absent from the pinned clone, so that function is unverified.
- Source files, freshness, finding payloads and check rationale are not bound in #56. They show as pending on the page.

## Checks run
- `devbox node scripts/betty_apps/check_internal_app.mjs .contract-39935d8` → `internal app checks passed` (contract copied into an untracked, excluded folder).
- Covered: bindings match the #56 manifest (table, fields, limit 1,000); page binds exactly three bindings; SG and SEA scope; severity desc then headline asc; top 8 with count; NULL severity sorts first; measured zero kept; NULL counts kept; empty bindings give the source fallbacks; missing why path; error, missing, truncated and malformed inputs rejected; unsupported country; refresh replaces the result; no form or network write in the page.
- Mutation check (run through devbox, not committed): five broken copies (severity order flipped; headline tie-break removed; NULL order flipped; truncation guard removed; scope order flipped). All five fail the checker.
- Fixture screenshots: headless Chromium, `--screenshot` on `file://`, synthetic #56 fixture, 1440 and 390, SG and SEA. Files in `docs/pr-internal-app/screenshots/`. Built with `docs/pr-internal-app/make_preview.mjs` on the host (it is a static file build, not the running App).

## Not run
- Mounted-browser captures and live data: not run. Headless captures only.
- Real Betty data, real Source Controls data at the stable #56 SHA: not run; Kai's stable SHA is pending.
- Interaction recording: not required (Ada, 10 Nov: fixture screenshots suffice for App renderers).
- Live import into BettyOS, deploy, publish, global nav: not run; none are in scope.
- 390 layout: the two wide tables (quality, requirements) scroll inside their wrapper and their right-hand columns are cut off at 390. Acceptable for a read-only table here; not a fix.

## Rollback
Delete `scripts/betty_apps/internal_app.html`, `scripts/betty_apps/check_internal_app.mjs` and `docs/pr-internal-app/`. Nothing else depends on them.
