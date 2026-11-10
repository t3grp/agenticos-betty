# M3 /skills-gap and /reskilling App panels

What: two App panel shells, `scripts/betty_apps/skills_gap_app.html` and `scripts/betty_apps/reskilling_app.html`, with callback checks in `scripts/betty_apps/check_skills_views.mjs`.
Why: BettyOS needs the two M3 routes from the frozen Betty source as their own panels.
Status: partial. No data is wired. The pages show an explicit "contract not pinned" state until Kai's M3 manifest lands.

## Source route finding (Betty `a62994725d609342a580dde06ed108c5a2e61f61`, read-only)
- `DASHBOARD_MODULE_ROUTES` in `betty-next/components/betty/data/dashboard-routes.ts` lists `/readiness`, `/skills-gap` and `/reskilling` as three module routes.
- `OPEN_DESIGN_MODULE_BY_PATH` in `betty-next/components/betty/shell/dashboard-shell-routing.ts` maps all three to module `m3`.
- Conclusion: `/skills-gap` and `/reskilling` are aliases of the one M3 module at source. The only per-route difference found is the title and description in `DASHBOARD_ROUTE_METADATA`. Not checked: whether the module renderer picks a default tab per route id. Not checked either: the route-level renderer's full tree (partial clone).
- The M3 tabs are `capability`, `readiness`, `demand-supply`, `learning`, `exploration`, `fde` (`m2-m3-readiness-view-model.ts`). No `skills-gap` or `reskilling` tab exists.
- So the two App panels are separate pages with their own titles, not a copy of the Readiness page. They do not duplicate the `/readiness` tab set.

## Checks run
- `devbox node scripts/betty_apps/check_skills_views.mjs` → `check_skills_views: 2 views, all assertions passed`.
- The check covers: loading before data, pending with no bindings, unknown country and sector, unavailable, truncated, over 1,000 rows, missing binding, non-array records, real zero rows, and repeated refresh. It also checks that each page calls only `agenticos.onData(render)`, uses no network calls and no `innerHTML`.

## Not run
- Running-app screenshots at 1440 and 390: not run. The pages have no data yet, so a before/after pair would only show the pending state.
- Scope and ALL semantics against real data: not run, the contract is not pinned.
- Vega exact-head review: not requested yet. It waits for the contract and screenshots.

## Rollback
Delete the two HTML files, the check script and this folder. No platform, publish or import state is touched.
