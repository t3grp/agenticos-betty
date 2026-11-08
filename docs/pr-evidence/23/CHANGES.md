# PR #23 detail (head 2a6e068b)

## Files
- `frontend/src/lib/betty/tables-source.ts` (new): reads the two Betty tables through `lib/tables-api.ts`; resolves "Betty · <name>" by exact match.
- `frontend/src/lib/betty/tables-source.test.ts` (new): 11 tests, 100% of the file.
- `frontend/src/lib/betty/api.ts`: fixture by default; tables when `NEXT_PUBLIC_BETTY_DATA_SOURCE=tables`. Profile always the default layout.
- `frontend/src/lib/betty/api.test.ts`: fixture default, tables delegation, default profile.
- `frontend/src/lib/betty/types.ts`: `pendingReviewCount` nullable.
- `frontend/src/components/betty/betty-executive.tsx`: "–" for a null KPI.
- `frontend/src/components/betty/betty-scope-filters.tsx` and tests: sector picker hidden in tables mode.
- `frontend/src/components/betty/betty-access-gate.tsx` and `.test.tsx`: gate on `tables:view`.
- `frontend/src/types/permissions.ts`: not changed. `tablesView` already exists on origin/betty; `bettyView` is absent on both branches.
- `frontend/src/lib/nav-sections.ts`: Betty entry under Monitoring, gated on `tables:view`. Before this PR origin/betty has no Betty entry.

## Rollback
Unset `NEXT_PUBLIC_BETTY_DATA_SOURCE` (back to fixture data), or revert the PR. No backend, migration or DB change.

## Not done / not checked
- Full repo coverage gate: not run here. Other Betty files are below 100% on origin/betty.
- Live Tables column labels: Ada's live read, after the 9 Nov data copy.
- Sector filter: hidden in tables mode (no sector column); the subtitle names only the country.
- Saved layouts: not mapped to Tables users; default layout shown.
- Pending-review count: no imported column; shown as "–".
- Recording: captured, not reviewed frame by frame.
- Tables-mode screenshots: captured at head 2a6e068b against a mocked AgenticOS Tables stub (not the live API). Before (BEFORE, `c42d59e6`, sector picker shown): `tables-before-sector-1440.png`, `tables-before-sector-390.png`. After (`2a6e068b`, sector picker hidden): `tables-after-1440.png`, `tables-after-390.png`. Both show Singapore headcount 1,792 from the stub. Fixture-mode shots above are unchanged.

## Nav evidence
- `nav-before-monitoring-1440.png`: origin/betty 2656d902, Monitoring expanded. Only "Background work"; no Betty link.
- `nav-tables-view-1440.png`: head 2a6e068b with tables:view, Monitoring expanded. Betty link shown.
- `nav-no-perm-1440.png`: head 2a6e068b without tables:view, Monitoring expanded. No Betty link.
