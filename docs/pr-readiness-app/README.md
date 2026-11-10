# Skills readiness app (M3) renderer

Status: draft. Synthetic data only. Live data is not verified.

## What this is
`scripts/betty_apps/readiness_app.html` renders the M3 readiness view as a native App:
source layout, tabs, hero, decision stats, named sections, and an explicit pending, loading, error, unavailable and empty state. It reads one binding, `skills_readiness`, through `agenticos.onData`.

## Dependency (not merged)
- Kai's contract, PR #53 (`kai/m3-skills-manifest`, head `f7bbe0e84a4f204b3f051f6f010bd515d88d9dce`): `scripts/betty_apps/skills_app_bindings.json`, the fixture, and the README.
- This PR does not copy those files. The field list in `BINDINGS` matches the manifest's 34 fields exactly (checked, see `checks.txt`).
- Until #53 merges, the page renders against the inline fixture rows in the checker. Nothing is published or imported.

## Semantics (from the source, `t3grp/Betty` `a6299472`, read only)
- Country scope: `country_code` = the chosen code and `readiness_scope` = `country`. Scope set: SG, TH, ID (MY is out of scope, #400).
- ALL: `country_code` NULL and `readiness_scope` = `all`.
- Sector scopes: the contract returns no rows, so the page shows "Not available". It never shows zeros.
- Measured: `readiness_score` and `target_readiness_score` both non-null. Below target: `readiness_gap` > 0.
- Null score is "Not measured", never 0. A score of 0 with a target is measured and below target.
- Truncated, `count` above 1000, or a malformed row is an error state. The page never shows partial data.

## Panels
Rendered (from `PANELS`): capability gap to target, supply vs demand, readiness trend, skills inventory, capability evidence, decision field, intervention feasibility, learning support.

Not rendered. Each one shows a pending note in the page with its reason:

| Panel | Exact reason |
|---|---|
| Readiness radar | Not ported in this batch. A rendering choice, not a data gap. BettyOS Lead to decide if it goes in this PR or a follow-up. |
| Career-level readiness, skill breadth, adjacency, skills at risk, evidence source mix, peer benchmark, out-of-scope signals | Reads outside `skills_readiness` in the source (agg and learning rollups). Not in the manifest. Not checked against the live query list. |
| Role families and skill to capability flow | Not in the manifest. |
| Learning coverage mix and validation checkpoints | Learning rollup and validation reads are outside `skills_readiness`. Not in the manifest. |
| Exploration (workbook diagnostics) | Not in the manifest. |
| FDE | Planned in the source (static). |

## Checks
`node scripts/betty_apps/check_readiness_app.mjs [skills_app_bindings.json]`: 27 checks, logic block only. Output in `checks.txt`.
The manifest check runs when the JSON path is given. Without it, the check prints SKIP, not PASS.

## Screenshots (`screenshots/`)
- `after-pending-1440.png`, `after-pending-390.png`: no data delivered yet.
- `after-ready-sg-1440.png`, `after-ready-sg-390.png`: SG rows from the synthetic fixture.
- Before: there is no readiness page on `betty` today, so there is no before image. The before/after pair does not apply to a new page.
- Captured with headless Chromium through `capture/make_preview.mjs`. The page is served from `file://` with the kit CSS and a stubbed `agenticos.onData`. This is not the running Betty App.

## Rollback
Delete `scripts/betty_apps/readiness_app.html`, `scripts/betty_apps/check_readiness_app.mjs` and `docs/pr-readiness-app/`. No other file changes.

## Not verified
- Live data, live Betty App, and the real `agenticos.onData` delivery.
- Sector scopes against real data (the source returns no rows, per the contract).
- Mobile tables scroll sideways inside their wrapper. The two columns at the far right are not visible at 390px without scrolling.
