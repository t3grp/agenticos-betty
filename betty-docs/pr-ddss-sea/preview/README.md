# DDSS SEA synthetic preview

Run `bun serve.mjs` from this directory to preview the branch under review at `http://127.0.0.1:5189/`. This Vite page uses only committed synthetic fixture rows and has no backend, authentication or live API.

The preview mirrors the server-projected DDSS response: a current scope marker and one synthetic total-count field. Role breakdowns, filters and competitor panels are deferred; no retained historical payload or live table is loaded.

For a baseline comparison, set `BETTY_PREVIEW_FRONTEND` to a clean worktree at the PR base commit and run the same command. `BETTY_PREVIEW_PORT` can select a different local port.

## Deferred links and total eligibility

Open `/betty/ddss-sea?country=SG&tab=demand` at 1440 and 390 pixels. The old Recruiting Demand link should retain Singapore and land on Overview. The synthetic 240 is a projected example. The preview does not exercise SQL, authentication or the API.

The [pinned pre-fix query](https://github.com/t3grp/agenticos-betty/blob/3a9943401a3b1642a514eaeeb567351d619495ed/scripts/betty/dashboard_tables.yaml#L3835) counted demand rows. The revised query groups distinct role IDs within each country by sector (`cluster`), role family (`role_job_family_group`) and their intersection. Any missing key, duplicate role, group below five or positive remainder below five withholds that country's total.

The API requires one complete four-country marker set from a single refresh, exactly one current totals row per country and an unchanged marker set after selection. Only an explicitly visible `ddss-safe-total-v1` count with all eligibility checks present and true reaches the browser. Legacy imports cannot supply this proof. A new import requires separate authorization.
