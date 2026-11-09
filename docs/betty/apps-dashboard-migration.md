# Betty dashboards as Apps

## Executive pilot

The shared Executive App reads the aggregate `dashboard_workforce_scope_rollup`
from Betty's read-only `betty_workforce` source. The loader reuses
`scripts/betty/import_dashboard_tables.py`, which writes the org-visible Virtual
Table `Betty · dashboard_workforce_scope_rollup` and upserts rows by
`country_code`. The pilot accepts at most 1,000 rows; an oversized source is
skipped by the importer rather than truncated. Only aggregate country counts
are bound to the shared App. Do not bind person, client, or actor-level records.

The current Executive bootstrap also reads `insight_card_stream`. Its rows carry
an `rbac_scope`, but App bindings return the same records to every viewer, so
that stream is excluded from this org-wide pilot.

Run a read-only preview first, then load with an organization API key whose
scopes include `tables:create` and `tables:edit`:

```sh
SOURCE_DATABASE_URL=... BETTYOS_API_URL=https://bettyos-api.t3.group \
  python scripts/betty_apps/load_executive.py --dry-run

SOURCE_DATABASE_URL=... BETTYOS_API_URL=https://bettyos-api.t3.group \
BETTYOS_TOKEN=... python scripts/betty_apps/load_executive.py
```

The Betty agent publishes `Betty Executive Dashboard` with one live binding to
that table, filtered to `country_code = SG`. It reads only `source_headcount`,
`scoped_headcount`, `excluded_headcount`, and `refreshed_at`, calls
`agenticos.onData(render)`, uses organization visibility, and has no public
link. Publishing the binding requires the page owner to consent to sharing the
query with everyone who can open the App.

Rollback: remove the binding and archive the App, then archive
`Betty · dashboard_workforce_scope_rollup`. The source database is read only;
no source rows or schema are changed.

## Porting the remaining dashboards

For each betty-next dashboard page, trace its API route to the exact source
queries, then use [dashboard-tables.md](dashboard-tables.md) to identify an
existing aggregate or define one grouped by the page's required dimensions.
Reject raw person, posting, enrolment, and client rows. Check the aggregate's
row count before publishing and keep every binding at or below 1,000 records.
Add only the fields the page renders. Publish the page through Betty's Apps
capability with live bindings and organization visibility; verify its values
against the matching betty-next query and capture desktop and mobile views.

Pages whose results or saved state vary by the signed-in person stay custom:

- Personal dashboard profiles and layouts stay custom. Their rows are keyed
  by the actor, and a shared App would show the owner's layout to every viewer.
- Ask Betty stays custom. It is an interactive, user-scoped conversation.
- Client-specific views stay custom until the App binding can enforce the
  viewer's client scope. Organization visibility alone is too broad.
- Source controls stay custom. They change data and require operator-only
  permissions rather than a shared read-only page.

Country-, sector-, and organization-wide workforce, learning, skills, and
market aggregates are App candidates once their inputs are pre-aggregated and
their binding stays within the record limit.
