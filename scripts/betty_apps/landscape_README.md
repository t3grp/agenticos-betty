# Landscape data loader

This is a bounded, fail-closed internal Landscape table contract for the BettyOS migration.
It reuses `scripts/betty/import_dashboard_tables.py`; it does not create a second
pipeline and it does not claim live destination data.

## Run

From the repository root:

```bash
SOURCE_DATABASE_URL='postgresql://…' \
  BETTYOS_API_URL='https://bettyos-api.t3.group' \
  BETTYOS_TOKEN='<api key>' \
  python3 scripts/betty_apps/landscape_loader.py --dry-run
```

`--dry-run` performs no writes. `--write` is available for Ada's controlled
execution only and requires the same environment. The loader refuses an absent
source URL, a manifest over five bindings, a table over 1,000 rows, an importer
`SKIPPED`/`FAILED` result, or a missing write credential.

## What is executable

The internal manifest binds the existing imported tables for country counts,
service-line mix, worker type, industry clusters, and the copied role-family
rollup. Each binding
preserves country scope, keys and source field names. The semantic checks cover:

- country and sector rows do not duplicate the same scoped slice;
- null headcount is marked `coverage=missing`, never coerced to zero;
- sector-scoped totals cannot exceed the country total;
- every supported binding stays within the 1,000-record ceiling.

This JSON is **not** a `publish_artifact` App bindings manifest. The BettyOS App
binding schema and a complete Landscape adapter are not implemented here; the
file is deliberately labelled `internal_table_contract_not_publish_artifact_bindings`.

## Concrete blockers to full M2 parity

The source `buildLandscapeModuleEnvelope` also reads `fetchMetrics`,
`fetchDemographics`, `fetchJobFamilyStructure`,
`fetchHeadcountWorkbookDiagnostics`, `fetchDdssDemandAnalytics`, and active M2
provenance. Their exact required fields are listed in `landscape_bindings.json`.
The current target manifest has candidate tables for some of these, but no
verified combined/bounded schema for the displayed nested payloads. The loader
therefore reports them as blocked instead of fabricating zeros or silently
truncating rows.

Source evidence: Betty commit `a62994725d609342a580dde06ed108c5a2e61f61`,
`betty-next/lib/betty/dashboard-modules.ts` (Landscape envelope) and
`dashboard-builders.ts` (Landscape output shape). The role-family rollup is not
treated as a derived pyramid result: the required derived fields are listed as
blocked until an existing importer extension provides them.

