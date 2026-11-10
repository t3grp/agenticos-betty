# Betty Workforce Landscape App slice

This draft renderer reads two org-only Betty Tables bindings: `Betty · agg_dashboard_metrics_by_sector` and `Betty · agg_job_family_structure`. Its supported scope is Singapore, Thailand or Indonesia and exactly one of `all`, `hps`, `mnc` or `big`.

The page uses only `agenticos.onData(render)`. It makes no API calls and contains no source rows. Missing, unavailable, truncated or incomplete bindings and absent country/sector slices show as unavailable. A real zero stays zero. The renderer checks both link sums against the aggregate total and checks the three Other counters against their matching `Other…` labels in both link lists. Link labels are written with `textContent`.

## Check

From the repository root, run `node scripts/betty_apps/check_landscape_app.mjs`. The check reads the binding manifest, exercises scope, zero, absent and error cases, parses JSON array values, verifies each Other counter against the links (including the repeated family bucket on both sides), and mocks the App data callback through initial render, filter changes and refresh.

## Integration limits

This is a partial renderer, not full Landscape parity. It does not include country comparison, service-line mix, sector pulse, career rows, demographics (tenure, employee type and industry), worker type, industry clusters, role-family counts or the grouped job-family breakdown. It adds no sidebar or platform navigation. The country and sector controls are local to this App; they are not global or persisted navigation state.

No App UUID is assigned here. The page is not published, and these bindings are not imported by this change. Do not describe it as live, complete, or accepted in BettyOS until the target tables are imported and a separately approved App is bound and reviewed. The tables contain org-only workforce aggregates; do not switch them to public visibility.

To roll back before publish, remove this renderer and its manifest. No platform or production state is changed by these files.
