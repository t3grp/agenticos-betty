# Native Landscape port evidence

Issue: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Base: `origin/betty` at `e3400c02185a22d64a11a967ef04260a9fe512ff`. The original local WIP commit `bbfed4e825e9007540619d94ed028ac2bc5c78d5` remains in this branch history.

## Behavior

The native `/betty/landscape` and `/betty/executive-landscape` routes retain the existing Executive access gate and read only through `frontend/src/lib/betty/tables-source.ts`. Landscape is a built module. Country, sector, and the three source tabs persist in the URL. Other modules retain their existing scope behavior.

Workforce Shape includes the source hero, Reinvention Partner shares and MD ratios, the selectable count/industry-share matrix, role demand trends or an explicit snapshot, career and management pyramids, optional ATP/comparison inputs, supervisory organizations, and the source planned age/gender state. Workforce Mix includes composition, the accessible job-family flow, industry rows, content fact/employee coverage, and contractor capacity. Retention Risk includes tenure, level progression, FTE bands, manager span, mobility, lifecycle, and key talent.

The source country-wide exceptions are labelled as all clusters. MD ratios and headcount-derived insights retain their source all-sector restriction. Counts use grouped integers, percentages one decimal, ratios `1 : n`, and ATP FTE at most one decimal. Withheld values remain hidden rather than becoming zero. Optional skill/specialisation inventory panels require their source workbook diagnostic inputs; those inputs are not in the approved imported table set. They are not fabricated from unrelated skills readiness rollups. The frozen source itself supplies no learning-mix rows.

## Seven added SELECT contracts

| Table                          | Published aggregate fields                                            |
| ------------------------------ | --------------------------------------------------------------------- |
| `agg_sg_landscape_career`      | Career, tenure, employee type and industry counts/shares by sector    |
| `agg_sg_landscape_md_ratio`    | Reinvention Partner MD/non-MD counts and ratios                       |
| `agg_sg_landscape_role_demand` | Role/family current and prior 30-day posting counts and window status |
| `agg_sg_landscape_sup_org`     | L3/L4 unit counts                                                     |
| `agg_sg_landscape_contractor`  | Active capacity, 90-day endings, service groups and end bands         |
| `agg_sg_landscape_content`     | Fact row counts and distinct current employee coverage                |
| `agg_sg_landscape_retention`   | Aggregate mobility, programme and key talent categories               |

These are SG slice contracts. Other countries retain existing imported aggregates and explicit missing-data states. Queries publish no person, client, supplier, source-row identifier or raw payload. No semicolon occurs in any new query. Each query fails closed before a serialized record reaches 100,000 characters; the fixture suite also serializes UUID-keyed Tables records.

Cells below five lose their original labels and enter `Other (<5 each)`. Small raw cells, small complementary populations, and unsafe differences across overlapping scope memberships trigger additional withholding across related scopes. This deliberately hides more than primary suppression alone. Blank categories enter safety checks before ranking. Ratios and changes never reconstruct hidden operands.

Each scope publishes a `snapshot_at` and `scope_marker`. The adapter selects the latest snapshot and removes markers. Explicit `withheld` flags override retained numeric cells. This protects keyed importer reruns, where absent rows and omitted null cells otherwise retain older values. The importer is unchanged.

## Synthetic visual evidence

Both sides render actual components: frozen betty-next `TalentLandscapePreBoardUi` and the native route/layout. Isolated harnesses replace authentication, organization and table reads with shared synthetic fixtures. Visible banners identify synthetic data. These are component comparisons, not authenticated live-data acceptance or a claim of pixel-identical rendering.

| Source tab      | 1440 px per view                        | 390 px per view                        |
| --------------- | --------------------------------------- | -------------------------------------- |
| Workforce Shape | [Comparison](comparison-shape-1440.png) | [Comparison](comparison-shape-390.png) |
| Workforce Mix   | [Comparison](comparison-mix-1440.png)   | [Comparison](comparison-mix-390.png)   |
| Retention Risk  | [Comparison](comparison-risk-1440.png)  | [Comparison](comparison-risk-390.png)  |

Individual source/native images use `source-{shape,mix,risk}-{1440,390}.png` and `native-{shape,mix,risk}-{1440,390}.png`. The native matrix uses accessible HTML cells; native charts include accessible data tables. The source and native applications retain their own shells.

## Verification

Final-head command results and head SHA are reported in the PR evidence. Complete local logs use unique run names under ignored `frontend/.dev-agent/landscape/logs/` and `.dev-agent/`.

Required commands:

- `python scripts/betty/test_landscape_native.py` with isolated PGlite configured through `PGLITE_MODULE_PATH`.
- Frontend Betty/Landscape Vitest tests, including scope filters and table adapters. A one-worker run avoids the observed fork-worker startup failures.
- Frontend `bun run lint`, scoped ESLint, `tsc --noEmit`, and `bun run check:i18n`.
- `git diff --check`, seven-entry-only YAML comparison, and frozen source hashes.

Known unrelated failures are preserved: whole-frontend lint has existing icons/artifacts/onboarding findings; i18n has 46 findings in the unchanged development component gallery. The prior WIP full-suite run reported an unchanged chat integration failure (`offers Stop after restoring awaiting_answer fails`). That historical report is not a final-head test result. No unrelated chat/i18n fixes are included.

## Source and operating boundaries

The frozen source remains read-only at `C:\Users\sherm\Betty\betty-next`, HEAD `4f402c7e6493681c8df0b45c8456d02b2355e6e6`. Pre-existing source edits are preserved. No source installation, build output or edits are made there. Synthetic comparison tooling and logs stay outside the committed application source.

No live import, deployment, publishing, permission change, backend change, existing schema change, row-level view or per-viewer entitlement change is included. Live numeric reconciliation remains unverified because this task explicitly forbids importing the new contracts. The PR must not be used as proof that production tables already contain these aggregates.
