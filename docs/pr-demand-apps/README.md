# Batch 2 demand Apps: /pipeline and /ddss-sea

Renderers for two BettyOS Apps, built on the batch 2 contract (`scripts/betty_apps/batch2_bindings.json`, pinned fixture `scripts/betty_apps/fixtures/batch2.json` at t3grp/agenticos-betty `5f73bd77` (blob d11e4b08, fetched from the API and hash-verified)).

## Files
- `scripts/betty_apps/pipeline_app.html`: App `pipeline`. Bindings `ddss_totals`, `ddss_cluster_gap`, `ddss_supply_stage`.
- `scripts/betty_apps/ddss_app.html`: App `ddss_sea`. Bindings `ddss_totals`, `ddss_status`, `ddss_skill_heatmap`.
- `scripts/betty_apps/check_demand_apps.mjs`: node check. Loads each file's logic block alone in a vm context.

## Rules the code enforces
- Null is Not measured, never 0. A sum with any null input is null.
- Demand roles = 0 (or no live roles) is Pending, never zero.
- DDSS is country-only. Any sector other than All sectors is "not available".
- A binding that is missing or pending shows pending. Unavailable, truncated (or over 1,000 rows), a repeated grain, an unknown stage or status, or an impossible value (for example gap roles above open roles) shows an error. Partial totals are never shown.
- Labels from the source are kept as they are: `(none)`, `Unclassified`.
- ddss_sea heatmap: sorted by open roles, top 80 shown; the note says how many were cut.
- No innerHTML and no inline on* handlers. Text is set with textContent.

## Run
    node scripts/betty_apps/check_demand_apps.mjs

Output is in `check-output.txt`. Screenshots are in `screens/` (fixture data, 1440 and 390 wide). The harness pages in `screens/harness/` inject the fixture; they are test-only.

## Styling
Both Apps are self-contained. The missing `lib/agenticos-3.css` link is removed; the page classes and tokens are inline in each file. The `ao-*` rules are minimal local styles, not copies of the source stylesheet.

At narrow widths, tables keep each label on one line inside a keyboard-focusable horizontal scroll region. The 390 CSS-pixel fixture screenshots show the left side of each table; scroll horizontally to inspect remaining columns.

## Source mapping (betty-next at a62994725, read-only)
- DDSS panels: `components/betty/modules/ddss-demand.tsx` and `ddss-demand-charts.tsx`.
- Bound and shown: "Role status composition" (ddss_status, as "Role status mix"); "Skill demand matrix" (ddss_skill_heatmap, as "Skill category heatmap"); "Candidate-pipeline coverage" (ddss_cluster_gap, pipeline App only).
- Source panels not bound in batch 2 are listed as pending in ddss_sea (18 items, exact source headings). They are not unchecked panels.
- Pipeline dispatch: not located in this pass. The pipeline App's two pending panels (Workbook provenance, Candidate role list) are App-defined, not verified source headings.

## Limits
- Screenshots use the fixture, not live data. Live acceptance is separate.
- The fixture is the canonical repo file at 5f73bd77 (blob d11e4b08). The checker runs against it.
- Insight order: N/A for these Apps. insight_cards and insight_provenance are bound to the internal App only, so there is no skip in the checker.
- The "before" image is the Apps with no data delivered (loading state), labelled as such. There is no deployed baseline.
- No publisher used yet; see the hand-off note.
- Rollback: revert this change (the two HTML files, the checker and docs are new files).
