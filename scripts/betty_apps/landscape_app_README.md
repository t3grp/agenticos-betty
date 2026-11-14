# Betty Workforce Landscape App slice

This draft renders three org-only Betty Tables bindings: `Betty · agg_dashboard_metrics_by_sector`, `Betty · agg_job_family_structure`, and `Betty · agg_landscape_composition`. Its local filters select Singapore, Thailand or Indonesia and one exact `all`, `hps`, `mnc` or `big` slice across all three bindings.

The page uses only `agenticos.onData(render)`. It makes no API calls and embeds no source rows. The composition binding feeds six accessible tables: country snapshot, top-five service lines, worker types, top-ten industry clusters, role families, and job-family groups. The job-family groups table is a separate source breakdown from the group-to-family links.

Counts in the stored country snapshot can differ from the metric rollup because they are independent source aggregates. Service shares use a pre-limit denominator, so the top five may sum below 100%. Industry clusters are limited to ten rows. Neither list is presented as a full population. Role-family and job-family-group rows retain the source headcount, count and share fields; the current source query sets headcount and count to the same value. Role-family rows retain the source's country-name exclusions. Human-review flags and source-trace text are shown as supplied; traces are text, not parsed or interpreted.

An empty source array renders an empty section. Missing or duplicate country/sector rows, unavailable or truncated bindings, malformed JSON, missing fields, invalid row values, or a null text cell in the composition section fail with an explicit App error. An absent count key is the exception and reads as suppressed. A count under 5, including zero, shows as `<5`, and a suppressed share shows as `Hidden`. A job-family slice that hides a bucket shows `(partial)` on its total and Other-count lines. Text values are rendered with `textContent`.

## Check

From the repository root, run `node scripts/betty_apps/check_landscape_app.mjs`. It checks the three binding manifests and exercises the actual `agenticos.onData` callback with array and JSON-string values, distinct countries and sectors, zero and empty data, suppressed slices (`<5` counts, `Hidden` shares, no `NaN`, `null` or `undefined` in rendered output), null text cells, independent stored snapshots, missing/duplicate rows, unavailable/truncated states, malformed JSON, review flags, trace text, filtering, and refreshed records.

## Integration limits

This remains a partial renderer. Missing panels are career/pyramid, sector pulse, demographics/heatmap/tenure, workbook diagnostics, headcount insights, DDSS, contractor, sup-org/retention, and provenance. Sidebar/platform navigation and global persistent filters remain unintegrated. The controls are local to this App.

No App UUID is assigned, and this page is not published. This change does not import the reviewed tables. Do not describe it as live or full Landscape parity until the tables are imported and a separately approved App is bound and reviewed. The aggregates are org-only; do not switch them to public visibility.

To roll back before publish, remove this renderer and its manifest. No platform or production state is changed by these files.
