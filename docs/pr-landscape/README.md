# Landscape port: local handoff

This is an incomplete local implementation of #122. The user stopped the work before opening a PR after reviewing the missing aggregate contracts. No PR, push, import, merge, or deployment was performed. The work remains uncommitted on `betty-landscape-port`, based on `origin/betty` at `e3400c02185a22d64a11a967ef04260a9fe512ff`.

## Implemented locally

- Native `/betty/landscape` and `/betty/executive-landscape` routes, with the existing Betty access gate unchanged. The checked-out gate uses `tables:view`; this change does not add or alter permissions.
- Country/sector query keys and filters for Landscape aggregates. The sector picker is enabled for Landscape only in Tables mode. Other modules retain their existing behavior.
- Workforce Shape, Workforce Mix, and Retention Risk views, aggregate cards, an accessible count/share matrix with selection, and a job-family Sankey with a data table.
- Counts below five and null counts stay hidden. Dependent percentages stay hidden. Matrix shares are withheld when a denominator includes a missing or suppressed cell. Partial job-family aggregates remain labeled as partial.
- Synthetic fixtures and focused tests. No source client records were copied into these files or screenshots.

All table reads use `frontend/src/lib/betty/tables-source.ts`. The current adapter reads `agg_landscape_composition`, `agg_dashboard_metrics_by_sector`, `agg_job_family_structure`, `dashboard_demographic_mix_rollup`, `dashboard_industry_heatmap_count_rollup`, `headcount_workbook_diagnostics`, and `source_files`. Aggregate slices are paged; an oversized slice fails rather than silently truncating. Diagnostics follow the latest headcount workbook with diagnostics, rather than reusing an older country's payload. Country-only diagnostic/matrix panels are not shown as sector results.

## Remaining parity work

The imported aggregate contracts do not supply career-level counts, MD ratios, role-level market trends, Sup-Org unit counts, or complete contractor/content coverage figures. These need additional approved aggregate contracts. This change does not read individual workforce, client, or contractor records to recreate them in the browser.

The implementation also has unfinished source behavior. Existing tenure, role-family comparison, and ATP inputs remain to be evaluated and wired. The source hero, partner ratios, source panel ordering, contractor view, content coverage, lifecycle/mobility/key-talent signals, and optional inventories are not fully reproduced. The current UI names missing panels explicitly. These states are not an agreed parity exclusion and must not be described as a completed #122 port.

The native matrix and source matrix use different rendering code. The native matrix is HTML with keyboard-accessible cells. The native Sankey includes a full accessible edge table; the source shows a group/family diagram. The screenshots show these differences; they do not certify pixel parity.

## Synthetic comparison screenshots

Each image uses a real component bundle. The left side renders betty-next's `TalentLandscapePreBoardUi`; the right side renders the native route component inside its Betty layout. Authentication, organization, and table reads are replaced only in the isolated preview harness. Both previews use the shared synthetic fixture definition. Neither preview is an authenticated deployment or live-data acceptance run.

| Width of each view | Side-by-side comparison | Individual images |
| --- | --- | --- |
| 1440 px | [Comparison](comparison-1440.png) | [Source](source-shape-1440.png), [native](native-shape-1440.png), [native mix](native-mix-1440.png), [native risk](native-risk-1440.png) |
| 390 px | [Comparison](comparison-390.png) | [Source](source-shape-390.png), [native](native-shape-390.png), [native mix](native-mix-390.png), [native risk](native-risk-390.png) |

Chromium reported `innerWidth` and document width of 1440/1440 and 390/390 for both previews. The native three-tab capture completed without page errors. The T3 preview snapshot tool timed out twice, so screenshots were captured with local Chromium in a fresh isolated browser context.

## Source protection

The source was read from `C:\Users\sherm\Betty\betty-next`, HEAD `4f402c7e6493681c8df0b45c8456d02b2355e6e6`. It calls the module M2 internally. The source had five pre-existing tracked-status entries. This task did not edit, build into, install into, or write fixtures into that checkout. The source renderer, workforce charts, and global CSS hashes were checked before and after the isolated build and remained unchanged.

Generated harnesses and source integrity evidence are local under `.dev-agent/landscape-local/`. Test logs are local under `frontend/.qa/logs/`. They are ignored and must not be committed as runtime configuration or private backups.

## Verification state

These are checks of the uncommitted worktree, not a final PR-head certification:

- Betty-focused run: 15 files, 71 tests; exit 0. Log: `frontend/.qa/logs/landscape-all-focused-20261116-101947-6d3e084c.log`.
- Typecheck: exit 0. Log: `frontend/.qa/logs/typecheck-current-20261116-102521-9f2345a1.log`.
- Frontend ESLint: exit 1, 15 errors and four warnings in unchanged icon, artifacts, and onboarding files. Log: `frontend/.qa/logs/lint-20261116-102244-c0022ef1.log`. Generated preview scratch was excluded.
- Full frontend tests: stopped after `chat-container.integration.test.tsx` reported one failed test, `offers Stop after restoring awaiting_answer fails`, after 17657 ms. The failure cause is unverified because the interrupted run did not print its final failure stack. The run did not complete and is not a full-suite result. Log: `frontend/.qa/logs/frontend-all-20261116-103218-fd292b43.log`. The Chat file is unchanged.
- i18n: exit 1, 46 findings, all in the unchanged component-gallery page. The rerun contains no Landscape findings after explicit exemptions for synthetic fixture cells and a CSS expression. Log: `frontend/.qa/logs/i18n-final-20261116-104233-9de22d60.log`.

The importer can retain an older cell when a new suppressed source cell is omitted. This read-side implementation cannot establish whether a returned value was retained that way. Existing stored-data cleanup still needs its separate approval; this task did not alter or clear imported rows.

Scoped Betty ESLint completed with exit 0. Log: `frontend/.qa/logs/landscape-final-lint-20261116-105016-21cbfa45.log`. This does not replace the recorded repository lint failure. The preview servers were stopped after screenshot capture.

Next action: agree on the missing aggregate contracts and remaining source behavior before resuming implementation. Preserve the user's stop before PR creation.
