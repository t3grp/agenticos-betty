# M3 /skills-gap and /reskilling App panels

What: two App panels, `scripts/betty_apps/skills_gap_app.html` and `scripts/betty_apps/reskilling_app.html`, wired to the pinned
`skills_readiness` binding. Checks: `scripts/betty_apps/check_skills_views.mjs`.
Depends on: t3grp/agenticos-betty PR #53 at `f7bbe0e84a4f204b3f051f6f010bd515d88d9dce` (manifest `skills_app_bindings.json`, fixture, README). This PR does not add those files. Merge #53 first; the check then runs with no argument.
Status: partial parity. Only the skills readiness rollup is bound. Other M3 panels are labelled pending on the pages.

## Source route finding (Betty `a62994725d609342a580dde06ed108c5a2e61f61`, read-only)
- `DASHBOARD_MODULE_ROUTES` (`betty-next/components/betty/data/dashboard-routes.ts`) lists `/readiness`, `/skills-gap`, `/reskilling`.
- `OPEN_DESIGN_MODULE_BY_PATH` (`betty-next/components/betty/shell/dashboard-shell-routing.ts`) maps all three to module `m3`.
- So `/skills-gap` and `/reskilling` are aliases of one M3 module at source. The only per-route difference is title and description (`DASHBOARD_ROUTE_METADATA`). Not checked: a per-route default tab in the renderer (partial clone).
- Each panel has its own title and its own sections. Neither copies the `/readiness` tab set.

## Semantics
- Country: `SG`, `TH`, `ID` select rows with `country_code` = code and `readiness_scope` = `country`. `ALL` selects rows with `country_code` NULL and `readiness_scope` = `all`. The string `'ALL'` is never used.
- Sector: the source has no sector-scoped rows. Any sector other than "All sectors" shows "unavailable" with no figures, not the country totals.
- Null vs zero: `readiness_score` NULL shows "Not measured"; a 0 shows as 0. Other null fields show "Not measured" (numbers) or "Not recorded" (text). Nothing is coerced.
- Empty: a country with no rows shows "Nothing was measured", not zero figures.
- Order: source order (`sort_order` asc). No re-ranking.
- Not shown: the demand/supply quadrant and the top-8 / top-5 ranking. Their source is outside this binding, so they are labelled pending. The Reskilling page lists its unbound panels as pending.

## Checks run
- `devbox node scripts/betty_apps/check_skills_views.mjs .contract-f7bbe0e` (pinned #53 files copied into an untracked folder) → `check_skills_views: 2 views, all assertions passed (contract .contract-f7bbe0e)`.
- Covered: the binding equals the pinned manifest; every rendered column is a pinned field; the fixture only uses pinned fields; SG and ALL return their own rows; TH is empty; each sector is unavailable; loading, unknown country and sector, missing, unavailable, truncated, over 1,000 rows, non-array records; a measured zero and a not-measured row both exist; refresh keeps the result.
- Mutation check: ALL matched as the string `'ALL'` makes the check fail (run and removed; not committed).

## Not run
- Running-app screenshots at 1440 and 390, before and after: not run. The mounted browser refused the local preview server (`127.0.0.1:8765`, "a service on this computer that no bot started"), and the preview is about 500 KB, too large to pass in by data URL. Preview builder: `betty-docs/pr-skills-views/make_preview.mjs`.
- Real data, scope and ALL against the live table: not run. Nothing is imported or published.
- Wiring in a real BettyOS App session (`agenticos.onData` delivering the binding): not run.
- Recording of interaction: not run.
- Vega exact-head review: not requested yet. Ada owns the review queue.

## Rollback
Delete the two HTML files, the check script and this folder. Nothing else depends on them.
