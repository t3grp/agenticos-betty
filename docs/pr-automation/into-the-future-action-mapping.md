# Into The Future and Action: panel mapping

Slice 4b, step 1 of 3 (#122, #152). Source: t3grp/Betty at
`d4f90ae06ebcf8078b2b3ee0fc6d708a11167ff2`, `betty-next/`:
`future-skills-content.tsx` (m13, `/into-the-future`) and `action-planning.tsx` (m8, `/action`).
Registry: `frontend/src/lib/betty/future-action.ts` (`FUTURE_ACTION_PANELS`).
Copy keys are under `betty.futureAction` unless they start with `planning.`
(`betty.planning`, shared with #132).

| Module          | Tab           | Source panel                            | Data source                                                                           | Status                                                     | Copy keys                                                                                 |
| --------------- | ------------- | --------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| into-the-future | country       | Skills demand by market                 | needs new table                                                                       | missing producer                                           | `panels.marketMatrix.*`, `planning.producerUnavailable`                                   |
| into-the-future | rp            | Skills demand by Reinvention Partner    | needs new table                                                                       | missing producer                                           | `panels.rpMatrix.*`, `planning.producerUnavailable`                                       |
| into-the-future | cluster       | Skills demand by industry cluster       | needs new table                                                                       | missing producer                                           | `panels.clusterMatrix.*`, `planning.producerUnavailable`                                  |
| into-the-future | account       | Skills demand by client account         | needs new table                                                                       | gated row-level                                            | `panels.accounts.*`, `gatedPanel`                                                         |
| into-the-future | navigate      | Navigate (RP → skill → accounts)        | needs new table                                                                       | gated row-level                                            | `panels.navigate.*`, `gatedPanel`                                                         |
| action          | readiness     | Lever allocation                        | needs new aggregate table (raw rows in `action_planning_scenarios`)                   | missing producer                                           | `panels.allocation.*`, `planning.producerUnavailable`                                     |
| action          | readiness     | Action readiness score (M8.2)           | needs new table                                                                       | missing producer                                           | `panels.readinessScore.*`, `planning.producerUnavailable`                                 |
| action          | watchlist     | Priority action watchlist (by priority) | `Betty · agg_sg_planning` (`action_planning` / `role_watchlist`)                      | aggregate                                                  | `panels.watchlist.*`, `columns.watchlist.*`, `days`, `planning.pooled`, `planning.hidden` |
| action          | watchlist     | Aging and overdue roles (role rows)     | needs new table                                                                       | gated row-level                                            | `panels.watchlistRoles.title`, `gatedPanel`                                               |
| action          | owners        | Owner matrix                            | needs new aggregate table (raw rows in `action_planning_scenarios`)                   | gated row-level                                            | `panels.ownerMatrix.title`, `gatedPanel`                                                  |
| action          | owners        | Named action owners (M8.4)              | needs new table                                                                       | missing producer                                           | `panels.namedOwners.*`, `planning.producerUnavailable`                                    |
| action          | interventions | Intervention link by level              | `Betty · agg_sg_skills_learning` (`learning` / `agg_interventions_learning_by_level`) | aggregate (joiner and promotion columns: missing producer) | `panels.interventions.*`, `columns.interventions.*`, `leverNote`, `planning.unavailable`  |
| action          | future        | Future workforce pyramid                | `Betty · agg_sg_landscape_career` (`metric = career`)                                 | aggregate                                                  | `panels.futurePyramid.*`, `columns.pyramid.*`                                             |

## Counts

| Module          | Aggregate | Gated row-level | Missing producer |
| --------------- | --------- | --------------- | ---------------- |
| into-the-future | 0         | 2               | 3                |
| action          | 3         | 2               | 3                |

## Why these panels are gated

- **account**: every row is one named client account (`account.name`) with its
  country, cluster, FY27 status, role counts, skills and RPs. That is a client-level
  record, not an aggregate. It waits for COO sign-off on #100.
- **navigate**: each skill expands to the named accounts that drive its demand
  (`accts[].n`), so it names clients too.
- **watchlist role rows**: one row per named role with its aging. The aggregate by
  priority replaces it, as `CLIENT_PANELS` did for row-level client panels.
- **owner matrix**: one row per action (scenario, impact, action), the review rows
  #100 covers.

## Producer notes

- The three skill matrices are ranked skill names from the curated SEA FY27 reference
  dataset. No table in `scripts/betty/dashboard_tables.yaml` holds them
  (`agg_sg_planning` `future_skills` / `unavailable` is always empty).
- Lever allocation reads `action_planning_scenarios`, a raw row table. The
  `agg_planning_native` `levers` slice is a share percent, not the same quantity.
- The FY27 joiner and promotion columns have no SG aggregate; they show
  "Not available".
- Only the SG producers exist, and only for all sectors. Another country shows
  `planning.producerUnavailable`; another sector shows `planning.scopeUnavailable`.
- Unsuppressed tables (`agg_career_pyramid`, top-level
  `agg_interventions_learning_by_level`) are not read.
- Client-side, counts under 5 pool into "Other (<5 each)" through `privateEstimates`
  (#132, #135) on top of the producers' own suppression. Learning hours and aging
  hide wherever their count is hidden.
