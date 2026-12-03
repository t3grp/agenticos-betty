# Port notes — Stream B: Readiness + Landscape

Branch: `feat/bettyos-port-b-readiness-landscape` (base `betty` @ `0d680846`).
Source: `t3grp/Betty` main @ `65386ff7` (2026-11-19). Audit: `GAP_AUDIT.md` §1–§3 rows 3–6, §6.

Stream B owns: readiness / skills-gap / reskilling views, `lib/betty/readiness*.ts`,
`lib/betty/landscape*.ts`, `hooks/use-betty-readiness*`, `hooks/use-betty-landscape*`,
`betty/readiness|skills-gap|reskilling` pages, and the existing `betty/landscape` page.
It does **not** touch the shared files (`modules.ts`, `[module]/page.tsx`, `messages/en.json`,
`betty-shell` / `header` / `module-nav` / `access-gate`, `lib/betty/api.ts`,
`tables-source.ts`, `types.ts`, `scope.ts`, `format.ts`) or Stream A / Stream C files.
Everything those files need from this stream is listed in §1 below.

## 1. Required follow-up entries (shared files this stream may not edit)

### 1.1 `messages/en.json` — 29 new keys

`bun run scripts/check-i18n.ts` reports 28 of these as "read but not in
messages/en.json" (26 unique keys — `pillars.title` is read three times:
pending, error and loaded branches); the other
three (`tabs.exploration`, `panels.serviceLine`, `panels.workerType`) are built
from template keys (`t(\`tabs.${tab}\`)`, `t(\`panels.${panel.key}\`)`), which the
checker cannot resolve. Until they land, the affected headings render as the
raw key.

`betty.readiness`:

| Key                         | English value                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `tabs.exploration`          | Exploration                                                                                            |
| `pillars.title`             | Readiness pillars                                                                                      |
| `pillars.pending`           | Pillar outcomes have not been imported yet.                                                            |
| `pillars.draft`             | Draft — awaiting review. Rule actions may change.                                                      |
| `pillars.average`           | Average readiness {average}/100 ({measured} measured)                                                  |
| `pillars.capability`        | Capability                                                                                             |
| `pillars.readiness`         | Readiness                                                                                              |
| `pillars.target`            | Target                                                                                                 |
| `pillars.demand`            | Demand                                                                                                 |
| `pillars.supply`            | Supply                                                                                                 |
| `pillars.action`            | Rule action                                                                                            |
| `pillars.overrideApplied`   | Override applied                                                                                       |
| `pillars.empty`             | No capabilities in this pillar yet.                                                                    |
| `pillars.skillsPending`     | Per-skill drill-down is pending — person_skills and skills rows are not imported.                      |
| `exploration.empty`         | No exploration charts in the latest diagnostics payload.                                               |
| `exploration.value`         | Value                                                                                                  |
| `skillsGap.supply`          | Supply                                                                                                 |
| `skillsGap.demand`          | Demand                                                                                                 |
| `skillsGap.decision`        | Decision                                                                                               |
| `skillsGap.quadrantNote`    | Ranked by market demand (top 8), showing the top 5. Indexes are relative to the maxima within those 8. |
| `skillsGap.quadrantPending` | No demand-supply rows to rank yet.                                                                     |

`betty.landscape`:

| Key                           | English value                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `comparison.note`             | Market demand comes from external postings; zero demand everywhere means no market data for this scope, not zero demand. |
| `pyramid.noDemand`            | No market demand data for this scope — demand is not shown.                                                              |
| `pyramid.mappedFamilies`      | Mapped role families                                                                                                     |
| `pyramid.mappedChange`        | {change}                                                                                                                 |
| `pyramid.mappedChangePending` | No snapshot at least 7 days old yet — change hidden until one exists.                                                    |
| `diamond.unknown`             | {total} of the workforce has no client coverage recorded, so it is not ranked.                                           |
| `panels.serviceLine`          | Service line mix                                                                                                         |
| `panels.workerType`           | Worker type mix                                                                                                          |

Notes on the values:

- `pyramid.mappedChange` is just `{change}` because the formatted delta already
  reads e.g. `+1 vs 20 Oct` (`formatMappedChange` in `landscape-supplements.ts`).
- The pillar rule-action labels (`Train`, `Hire`, `Borrow/Rent`, `At risk`,
  `On track`, `Not assessed`) and the quadrant decisions (`Hire urgently`,
  `Defend`, `Monitor`, `Deprioritize`) are source-defined data labels, rendered
  as-is — the same treatment `decisionForQuadrant` already carries
  (`// i18n-exempt: source-defined decision labels, stored as data like other
imported labels`). They are **not** catalog keys; do not add them to `en.json`.
- `betty.modules.skills-gap.title`, `betty.modules.reskilling.title` and
  `betty.modules.readiness.title` already exist in the catalog.

### 1.2 `frontend/src/app/[locale]/(dashboard)/betty/[module]/page.tsx` — dispatch update

The `[module]` route still dispatches all three ids to the shared component:

```ts
if (module === "readiness" || module === "skills-gap" || module === "reskilling")
  return <BettyReadiness moduleId={module} />;
```

This stream adds dedicated static pages that win over the dynamic route
(`betty/readiness/page.tsx` → `BettyReadiness`, `betty/skills-gap/page.tsx` →
`BettySkillsGap`, `betty/reskilling/page.tsx` → `BettyReskilling`), so the
`[module]` dispatch for those ids is effectively dead code once this lands.
A follow-up may delete the three ids from that branch; nothing else in the
file needs to change.

### 1.3 `frontend/src/lib/betty/modules.ts` — nothing needed

The `readiness`, `skills-gap`, `reskilling` and `landscape` module ids already
exist in the registry with titles and descriptions.

## 2. Readiness parity (source: `modules/skills-readiness-preboardui.tsx`, 667 lines)

Source tabs `capability | readiness | demand-supply | learning | exploration | fde`.
The shared `BettyReadiness` view keeps all six; skills-gap and reskilling are
now distinct views (`BettySkillsGap`, `BettyReskilling`) instead of a
`moduleId` variant.

| Source tab / panel                                                                                                                                 | BettyOS state                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| capability — composition, role family, depth, specialist, confidence, career, breadth, adjacency, risk, evidence, flow, availability, out-of-scope | Closer. Panels render from the Tables aggregates (`agg_*`, `dashboard_*_rollup`).                                                                                                                                                                                                                                                                                                 |
| capability — readiness pillars + rule actions                                                                                                      | Closer. `BettyReadinessPillars` renders the six pillars (Industry, Functional, Delivery, Client, Commercial, Early career pipeline) plus Unassigned, with Train / Hire / Borrow-Rent / At risk / On track / Not assessed, rule reasons, override markers and a draft note. Sourced from `readiness_rule_outcomes`, `readiness_pillars`, `readiness_rule_settings` + draft counts. |
| readiness — radar, gap-to-target, pressure                                                                                                         | Closer. Panels render from `dashboard_skills_readiness_rollup`.                                                                                                                                                                                                                                                                                                                   |
| demand-supply — decision field, intervention feasibility                                                                                           | Closer. The quadrant is the dedicated skills-gap view (§3); intervention renders from the rollup.                                                                                                                                                                                                                                                                                 |
| learning — coverage, contributions calendar, totals                                                                                                | Closer. Panels render from `dashboard_learning_capability_rollup`, `agg_learning_completion_daily`, `agg_learning_completion_coverage`.                                                                                                                                                                                                                                           |
| exploration — workbook exploration gallery                                                                                                         | Closer. `BettyReadinessExploration` renders one ranked table per chart (top 10, values > 0 only) from the latest `headcount_workbook_diagnostics` payload; the tab is offered only when it has rows. See divergence §5.                                                                                                                                                           |
| fde — Forward Deployed Engineer capability                                                                                                         | Pending. Source is itself planned ("awaiting an FDE capability planning source"); renders as planned, never fabricated.                                                                                                                                                                                                                                                           |

## 3. Skills-gap parity (source route `/skills-gap`)

| Source element         | BettyOS state                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demand-supply quadrant | Closer. `BettySkillsGapQuadrant`: SVG scatter + a table naming every dot with supply / demand / indexes / decision. Rank top 8 by market demand, display top 5; indexes are `round(value / max in the 8 * 100)`; decisions: demand ≥ 60 & supply < 45 → "Hire urgently", ≥ 60 & ≥ 45 → "Defend", < 60 & ≥ 45 → "Monitor", else "Deprioritize". Pooled, out-of-scope and zero-demand rows are never ranked. |
| Gap to target          | Closer. `panels.gap` from the readiness rollup.                                                                                                                                                                                                                                                                                                                                                            |
| Skill breadth          | Closer. `panels.breadth` from `agg_skill_breadth`.                                                                                                                                                                                                                                                                                                                                                         |
| Capability adjacency   | Closer. `panels.adjacency` from `agg_capability_adjacency`.                                                                                                                                                                                                                                                                                                                                                |
| Skills at risk         | Closer. `panels.risk` from `agg_skills_at_risk`.                                                                                                                                                                                                                                                                                                                                                           |
| Evidence source mix    | Closer. `panels.evidence` from `agg_evidence_source_mix`.                                                                                                                                                                                                                                                                                                                                                  |
| Peer benchmark         | Closer. Shared `BettyReadinessPeers`.                                                                                                                                                                                                                                                                                                                                                                      |

## 4. Reskilling parity (source route `/reskilling`)

| Source element                    | BettyOS state                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Transition pathways               | Closer. The pillar rule actions are the pathways (same `BettyReadinessPillars` panel as readiness; renders as pending until the pillar tables are imported). |
| Intervention feasibility          | Closer. `panels.intervention` from the readiness rollup.                                                                                                     |
| Readiness by career band          | Closer. `panels.career` from `agg_career_level_readiness`.                                                                                                   |
| Learning coverage + contributions | Closer. `panels.coverage` + `panels.calendar` from the learning rollups.                                                                                     |
| Skills at risk                    | Closer. `panels.risk` from `agg_skills_at_risk`.                                                                                                             |

## 5. Landscape parity (source: `modules/talent-landscape-preboardui.tsx`, 892 lines)

Source tabs `shape | organization | risk`. Built on the in-flight track:
aggregate PR #51 and renderer PR #50 are both merged (2026-11-10); this stream
adds the overlays, the `?tab` switch parity and the live rollups on top of them.

| Source tab / panel                                                                                         | BettyOS state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shape — partner, MD ratio, matrix, role demand, career, management, supOrg                                 | Closer. Panels render from the composition aggregate + native SG tables.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| shape — pyramid overlay (market demand vs internal census by role family)                                  | Closer. `LandscapePyramidOverlay` in `LandscapeSupplement`, from `dashboard_role_family_comparison_rollup`. Zero demand everywhere = no market data, not zero demand. Mapped count = families with mapped headcount; week-on-week change compares against the latest `role_family_mapping_snapshot` ≥ 7 days old and stays hidden until one exists.                                                                                                                                                                                    |
| organization — workforce, employee type, job family, job profile, role family, industry, industry clusters | Closer. Panels render from the composition aggregate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| organization — diamond overlay (client and diamond coverage)                                               | Closer. `LandscapeDiamondOverlay` replaces the plain diamond panel. Categories naming missing data (`unspecified`, `unknown`, `unclassified`, `n/a`, `none`, `-`, `—`, `unmapped`, `not provided`) are stated as unclassified, never ranked. The unclassified total is a percent share of the workforce, as in the source `RankedKnown` (`unit="percent"`): `buildDiamondOverlay` sums the percent column, and the caption reads "`{total}` of the workforce has no client coverage recorded, so it is not ranked." — not a headcount. |
| organization — service line / worker type mix (live)                                                       | Closer. `dashboard_service_line_mix_rollup`, `dashboard_worker_type_rollup`, `dashboard_industry_cluster_rollup` read live for sector "all" and cross-check the composition rows (`attachLandscapeMixRollups`). Cluster labels map `HMPS/HPS → Health & Public Service`, `MNC → MNC`, `BIG → BIG` (e.g. `HMPS - Public Service Aligned` → `Health & Public Service · Public Service Aligned`).                                                                                                                                         |
| risk — tenure, time at level, FTE, manager span, mobility, lifecycle, key talent                           | Closer. Panels render from the composition aggregate + native tables. Retention risk renders from the existing risk panels.                                                                                                                                                                                                                                                                                                                                                                                                            |

## 6. Pending (not done in this stream)

- **Figure comparison against Betty Next** — not done. No live Tables
  verification and no screenshots; no module is claimed exact. Per-module
  verdicts are "closer" / "still partial" (FDE), never "exact".
- **FDE source** — the source itself has no FDE capability planning source.
- **Pillar per-skill drill-down** — pending; needs `person_skills` / `skills`
  rows, which the importer drops. Pillars carry `skills: null` and the UI says
  so (`pillars.skillsPending`).
- **Exploration skills/learning split** — the source splits skills vs learning
  exploration into two payloads; BettyOS imports one country
  `headcount_workbook_diagnostics` payload, so the gallery is unified
  (documented divergence, §7).
- **Mapped-change snapshot** — the change needs a `role_family_mapping_snapshot`
  row ≥ 7 days old; until one exists the change stays hidden (by design).
- **Live rollup tables** — `dashboard_service_line_mix_rollup`,
  `dashboard_worker_type_rollup`, `dashboard_industry_cluster_rollup` and
  `role_family_mapping_snapshot` are not yet imported; all supplementary reads
  fail soft (return `null` / `[]`) and the panels render as pending.

## 7. Documented divergences (decisions, not silent changes)

- **MY is in scope in BettyOS but out of scope in Betty Next (#400).**
  The port does not filter MY out; scope handling is unchanged from BettyOS.
- **BettyOS gates on `tables:view`, not per-user entitlements.** The app-map
  doc flags this as needing owner consent; this stream changes nothing about it.
- **Unified exploration gallery.** See §6: one country diagnostics payload
  instead of the source's two (skills / learning) payloads.
- **Live-rollup cross-check.** The composition aggregate already embeds the
  service-line / worker-type / industry-cluster mix for sector "all"; the live
  rollup reads are a field-by-field cross-check that overwrites the
  `industryClusters` panel with mapped-label points and adds `serviceLine` /
  `workerType` panels. The composition `workforce` percent panel is untouched.
- **Supplementary reads fail soft.** Pillars, exploration, rollups and snapshots
  return `null` / `[]` when their tables are not in AgenticOS Tables yet
  (matching the `BettyTableError` "is not in AgenticOS Tables | has no column"
  shape); other errors still throw. A read that fails for any other reason
  renders the load-error state (`loadError`), not the pending copy: the
  pillars panel and exploration gallery take an `isError` flag, the landscape
  page shows the load error on the organization tab when the rollups read
  fails, and the pyramid overlay shows it in place of the mapped-change
  pending copy when the snapshots read fails.

## 8. Blockers

- **Frontend images / live host.** This stream ships no frontend images and
  does not touch the live host. `bettyos.t3.group` still serves the stock
  upstream frontend 1.52.0, so no `/betty` change is live until a BettyOS
  frontend image ships.
- **`en.json` keys (§1.1) and the `[module]` dispatch (§1.2)** need the
  follow-ups above; the new views render raw keys until the catalog lands.

## 9. Verification (this branch, 2026-11-21)

- `tsc --noEmit`: clean (run with `NODE_OPTIONS=--max-old-space-size=4096`;
  the uncapped run is OOM-killed on this VM — exit 137).
- `bun run scripts/check-i18n.ts`: exit 1, expected — 27 messages read but not
  in `messages/en.json` (§1.1). No hardcoded-string findings remain.
- vitest (all touched files, run individually — the 1.5-CPU VM starves
  parallel workers): **119 passed, 0 failed**.
  - `src/lib/betty/readiness.test.ts` 23, `landscape.test.ts` 21,
    `landscape-tables.test.ts` 8, `landscape-supplements.test.ts` 13.
  - `src/hooks/use-betty-readiness*.test.tsx` + `use-betty-landscape*.test.tsx`
    6 (incl. the pre-existing `use-betty-readiness` / `use-betty-landscape`
    tests).
  - `src/components/betty/betty-readiness.test.tsx` 10,
    `betty-readiness-supplements.test.tsx` 7, `betty-skills-gap.test.tsx` 4,
    `betty-reskilling.test.tsx` 3, `betty-landscape.test.tsx` 11,
    `betty-landscape-charts.test.tsx` 9, `betty-landscape-extra.test.tsx` 4.
- Prettier: clean on all touched files.

## 10. Review fixes (2026-11-21, on head `a5d10b4f`)

Reviewer verdict was FAIL; three fixes, all on this branch, no shared files
touched:

1. **check:i18n hardcoded strings (8).** The `i18n-exempt` comments in
   `readiness-fixtures.ts` / `landscape-fixtures.ts` sat on the closing `},`
   lines, but the checker only covers a comment's own line and the one below
   it. The marker now sits on each flagged string's own line (6 in
   `readiness-fixtures.ts`, 2 in `landscape-fixtures.ts`). `check:i18n` then
   reports **0 hardcoded-string findings**; the missing-keys section lists 28
   lines (26 unique keys + `pillars.title` read three times — pending, error
   and loaded branches), the same 29-key owed set as §1.1, exit 1 as expected
   until reconciliation adds them.
2. **Diamond unknown total used the wrong unit.** `buildDiamondOverlay`
   summed `row.count` and the overlay rendered it as a headcount. The source
   chart is percent-unit (`RankedKnown` `unit="percent"`), so it now sums the
   percent column; a row with no percent adds nothing. The caption is the
   source-style `diamond.unknown` value in §1.1 ("`{total}` of the workforce
   has no client coverage recorded, so it is not ranked."), rendered as e.g.
   `40.0%`. Tests now use count ≠ percent (600/60, 400/40) so the unit is
   covered.
3. **Supplementary-query errors read as "not imported yet".** The fetchers
   already return `null` / `[]` only for a missing table and throw otherwise,
   but the components rendered the pending copy on any failure. The pillars
   panel and exploration gallery now take an `isError` flag and render the
   load-error state; the exploration tab stays offered on error so the error
   is visible; the landscape page shows the load error on the organization
   tab when the rollups read fails, and the pyramid overlay shows it in
   place of the mapped-change pending copy when the snapshots read fails.
   Missing-table fail-soft is unchanged.

Re-verified on the fixed head: vitest **125 passed, 0 failed** (119 baseline

- 6 new: readiness 11, supplements 9, reskilling 4, landscape 12,
  landscape-charts 10; lib 65, hooks 6, components 54); `tsc --noEmit` clean
  (capped); Prettier clean; `check:i18n` exit 1 on the 29 owed keys only, 0
  hardcoded-string findings.

## 11. Review follow-ups (PR #175)

Decisions from Betty Lead's review of head `0f9b9ab7`, implemented on this branch:

1. **Unplotted capabilities are counted, not dropped silently.** A capability
   with market demand but no supply data stays out of the quadrant and the top
   8. Under the chart, `BettySkillsGapQuadrant` states "N capabilities have no
   supply data and are not plotted" (`betty.readiness.skillsGap.unplotted`, an
   ICU plural). Nothing is shown at N = 0. A capability with no market demand
   is never ranked, as before.
2. **Mapped role family count: assumed definition, for the owner to confirm.**
   The live count is the number of canonical role families with visible
   internal headcount: the per-family sum of `internal_supply` is at least 5,
   and empty keys and `OTHER_UNCLASSIFIED` are excluded. It counts every family
   in the country's `dashboard_role_family_comparison_rollup`, whatever its
   market demand. The snapshot count (`role_family_mapping_snapshot.mapped_role_family_count`)
   is assumed to use the same definition and the same floor of 5. Its
   definition lives in the snapshot importer, which is not in this repo, so
   **the owner of that importer must confirm or correct this**. If the two
   definitions differ, change `buildMappedRoleFamilies` and
   `attachLandscapeSupplements` together.
3. **`expertPlus` and `bench` are null when the source omits them, never 0.**
   No panel shows either value yet, so no "Not available" text is rendered for
   them. If a panel is added, it must render null as unavailable.
4. **The diamond unknown total is withheld when any unclassified share is
   missing.** This replaces §10 item 2 for that case: the total is `null`, the
   caption reads `diamond.unknownUnavailable`, the missing share shows as "Not
   available", and the headcount sits in its own column.
