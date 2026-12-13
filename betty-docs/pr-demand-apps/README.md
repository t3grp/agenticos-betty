# Batch 2 demand Apps: /pipeline and /ddss-sea

Base: #58 integration parent `6a5efe75` (`trim/batch2-demand-renderers`), based on #56 head `7abe5e8d` (`kai/batch2-ddss-internal`). Fixture: canonical `scripts/betty_apps/fixtures/batch2.json`, git blob `d11e4b08`, pinned at `5f73bd77`. Contract: `batch2_bindings.json`, blob `d9f3d95e`.

## What this pass changes

- `pipeline_app.html`: the page now follows betty-next's M4 market view. `/pipeline` dispatches M4 (`dashboard-shell.tsx`). Its six tabs are the source `TABS`. Each source panel is listed under its literal heading and shown as pending. The two App-invented pending headings (`Workbook provenance`, `Candidate role list`) are removed. The DDSS tables are kept under All charts, labelled "Supplemental".
- `check_demand_apps.mjs`: six source-structure assertions added (42 checks in total).
- `ddss_app.html`: unchanged from #58 (true M10 behaviour).
- `screens/`: fixture captures from the styled HTML. The Job Postings view is captured in fixed-width iframes at CSS 1440 × 640 and 390 × 1231; the saved PNGs are 1267 × 563 and 339 × 1071 after browser downscaling. Both show all five pending panels. The mobile image is not a native 390 px viewport capture or a live BettyOS screen. These adjacent previews are synthetic, may show small aggregate counts, and are not evidence of production suppression or suitable standalone public-facing product evidence.

## Source mapping (betty-next `a62994725`, read-only)

| Tab (source label) | Source component | Literal headings mapped | Not mapped |
|---|---|---|---|
| Overview | `M4OverviewPanel`, `m4-signals-sections.tsx` | Workforce trend; Talent flow; Job-seeker sentiment; Employer review pulse; Tension signals | Competitor watch title (built at runtime by `m4CompetitorWatchTitle`); Glassdoor comparison heading |
| Employer Reviews | `M4ReviewsPanel`, `m4-signals-sections.tsx` | Employer review pulse | Curated-reviews component |
| Talent Flow & Sentiment | `M4MarketTab`, `m4-market-tab.tsx` | None (chart titles come from the view model at runtime) | All of it |
| Job Postings | `M4PostingsPanel`, [`m4-postings-sections.tsx`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/components/betty/modules/preboardui/m4/m4-postings-sections.tsx#L197-L207); [`m4-pay-section.tsx`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/components/betty/modules/preboardui/m4/m4-pay-section.tsx#L53-L56) | Role family demand; Skill cluster demand; Advertised pay by role family; Top hiring companies; Sector tag review | Ranked panel titles (runtime) |
| Signal Quality | `M4SignalQualityPanel`, `m4-postings-sections.tsx` | Leadership confidence; Talent sentiment; Michael Page Talent Trends (% of respondents); Sentiment takeaways; Sentiment evidence coverage; Evidence source coverage; Market intelligence digest | None |
| All charts | `dataGallery` slot, `market-intelligence-preboardui.tsx` | None (gallery has no fixed headings) | Gallery content |

The pay section is listed as a source panel because its heading is fixed, though its component is not imported by the market tab.

## Rules the code enforces

- Null is Not measured, never 0. A sum with a null input is null.
- Demand roles 0, or no live roles, is pending.
- A sector other than "All sectors" is not available (DDSS is country-only).
- A missing binding is pending. Unavailable, truncated, over-cap, repeated-grain, unknown-stage and impossible values are errors.
- Source panels carry no figures. They stay pending until a market binding is added.
- No `innerHTML`, no inline `on*` handlers. Tables scroll inside their own box.

## Run

    node scripts/betty_apps/check_demand_apps.mjs

Output is saved in `check-output.txt`: `OK 42 checks passed.`

## Limits

- No M4 market data is bound in batch 2, so every source panel is pending. This is structure only, not parity.
- Screenshots use fixture-injected harness pages. They are not live.
- Not published, not pushed, not deployed. Live acceptance not claimed.

## Rollback

Revert the files in this change set. The fixture and bindings are unchanged.
