# Skills readiness app (M3) renderer

Status: draft. Synthetic data only. Live data is not verified.

## What this is
`scripts/betty_apps/readiness_app.html` renders the M3 readiness view as a native App:
source layout, tabs, hero, decision stats, named sections, and an explicit pending, loading, error, unavailable and empty state. It reads one binding, `skills_readiness`, through `agenticos.onData`.

## Dependency (not merged)
- Kai's contract, PR #53 (`kai/m3-skills-manifest`, head `f7bbe0e84a4f204b3f051f6f010bd515d88d9dce`): `scripts/betty_apps/skills_app_bindings.json`, the fixture, and the README.
- This PR does not copy those files. The field list in `BINDINGS` matches the manifest's 34 fields exactly (checked, see `checks.txt`).
- Until #53 merges, the manifest check is SKIP, not PASS. The page renders against the inline fixture rows in the checker. Nothing is published or imported.

## Semantics (from the source, `t3grp/Betty` `a6299472`, read only)
- Country scope: `country_code` = the chosen code and `readiness_scope` = `country`. Scope set: SG, TH, ID (MY is out of scope, #400).
- ALL: `country_code` NULL and `readiness_scope` = `all`.
- Sector scopes: the contract returns no rows, so the page shows "Not available". It never shows zeros.
- Measured: `readiness_score` and `target_readiness_score` both non-null. Below target: `readiness_gap` > 0.
- Null score is "Not measured", never 0. A score of 0 with a target is measured and below target.
- Every numeric field must be null or a finite number. Any other value is an error row, never NaN in the counts.
- Truncated, `count` above 1000, or a malformed row is an error state. The page never shows partial data.

## Panels
Rendered (from `PANELS`): capability gap to target, supply vs demand, readiness trend, skills inventory, capability evidence, decision field, intervention feasibility, learning support.

Not rendered. Each one shows the reason below in the page, word for word from `PENDING_PANELS` (FDE from its own branch):

| Panel | Reason shown in the page |
|---|---|
| Readiness radar | Not ported in this batch. A rendering choice, not a data gap. |
| Career-level readiness, skill breadth, adjacency, skills at risk, evidence source mix, peer benchmark, out-of-scope signals | Source reads outside skills_readiness (agg_* and learning rollups). Not in this manifest. |
| Role families and skill to capability flow | Not in this manifest. |
| Learning coverage mix and validation checkpoints | Learning rollup and validation reads are outside skills_readiness. Not in this manifest. |
| Exploration: skills and learning exploration | Workbook diagnostics are not in this manifest. |
| FDE | Planned. Awaiting an FDE capability planning source. |

The "outside skills_readiness" reasons come from the source inventory (`source-inventory.md`). They are not yet checked against the source's live query list.

## Checks
`node scripts/betty_apps/check_readiness_app.mjs [skills_app_bindings.json]`: 30 checks, logic block only. Output in `checks.txt`.
The manifest check runs when the JSON path is given. Without it, the check prints SKIP, not PASS.

## Screenshots (`screenshots/`)
- `after-pending-1440.png`, `after-pending-390.png`: no data delivered yet.
- `after-ready-sg-1440.png`, `after-ready-sg-390.png`: SG rows from the synthetic fixture.
- Before: there is no readiness page on `betty` today. The "before" state is the pending page (no data delivered yet), labelled as such. No deployed baseline is claimed.
- Capture method: headless Chromium (`capture/make_preview.mjs`), on a local HTTP preview served with `python3 -m http.server` on 127.0.0.1. The kit CSS is copied beside the page, and a preview harness stubs `agenticos.onData` with Kai's PR #53 fixture rows. These are not mounted-Browser captures, and they are not the running Betty App.
- Mounted-Browser gate: open. The mounted Browser could not load the local preview. It blocks localhost ("a service on this computer that no bot started") and accepts only http(s), about:blank and data: addresses, with data: URLs capped at 8192 characters. No forwarding option was available. Desktop and mobile captures through the mounted Browser are therefore missing. Running-app evidence needs a deployed App, which this PR does not do.

## Rollback
Delete `scripts/betty_apps/readiness_app.html`, `scripts/betty_apps/check_readiness_app.mjs` and `betty-docs/pr-readiness-app/`. No other file changes.

## Not verified
- Live data, live Betty App, and the real `agenticos.onData` delivery.
- Sector scopes against real data (the source returns no rows, per the contract).
- Running-app before/after screenshots (see capture limit above).
- Mobile tables scroll sideways inside their wrapper. The far-right columns are not visible at 390px without scrolling.
