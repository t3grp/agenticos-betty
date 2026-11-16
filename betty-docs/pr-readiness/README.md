# Native readiness views: slice 2 evidence

Issue: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Prepared base: `d5a13515aabdfc11f29cbebb3fbb1edd291bb862`, branch `betty-readiness-port`. No fetch, pull or remote reference update was run.

## Source and native behavior

The frozen `t3grp/Betty` source maps `/readiness`, `/skills-gap` and `/reskilling` to the same M3 Skills Readiness component. These native routes share one implementation and retain their individual module titles. Tabs use the source query slugs: `capability`, `readiness`, `demand-supply`, `learning`, `fde`.

The existing Betty shell, scope filters, access gate and Tables client remain in use. Readiness includes aggregate capability supply, proficiency and scope rows, specialist depth, evidence, career bands, breadth, adjacency, retention signals, peer comparisons, target gaps, supply/demand charts, intervention scores and learning coverage. Learning dates have a calendar and an accessible data table. Distinct learners across the coverage window come from their own aggregate, never from summed daily counts. FDE retains its source planned state.

Null scores remain unmeasured. Withheld cells cannot produce chart geometry or target-gap conclusions. Counts use grouped integers, scores use `/100`, percentages use one decimal and other decimal values use at most two places. A gap to target is a non-negative score-point shortfall.

Workbook diagnostic galleries, optional inventories, validation checkpoints and family panels need additional matching aggregate inputs. This change does not fabricate those inputs. The native tables are an accessible presentation of available aggregates; this evidence does not establish complete visual or live-data parity with every optional source panel.

## New aggregate table

`agg_readiness_native` becomes **Betty · agg_readiness_native** after a separately authorized import. It publishes one aggregate object per record for nine slices:

| Slice                                  | Description                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `dashboard_skills_readiness_rollup`    | Capability supply, proficiency, readiness, targets and intervention evidence |
| `agg_career_level_readiness`           | People and weighted depth by career band                                     |
| `agg_skill_breadth`                    | People by number of capabilities                                             |
| `agg_capability_adjacency`             | Aggregate co-occurrence of capability pairs                                  |
| `agg_skills_at_risk`                   | Capability holders, roster exits, terminations and depth                     |
| `dashboard_learning_capability_rollup` | Learning-category counts and classification metadata                         |
| `agg_learning_completion_daily`        | Completion events, distinct learners and hours per date                      |
| `agg_learning_completion_coverage`     | Whole-window completion and distinct-learner totals                          |
| `agg_evidence_source_mix`              | People by evidence type                                                      |

The source supports SG, TH, MY and ID. Each country is aggregated independently. These feeds have no sector breakdown, matching the source loaders; a sector selection receives an unavailable state, not mislabeled country totals. No global or sector-subset counts are published by this entry, so it creates no additional overlapping scope pair for differencing. Secondary suppression applies per count metric and group. Repeated capability totals are deduplicated before pooling; proficiency and status cells share a capability suppression group. Small count cells enter `Other (<5 each)` and publish only when the pool qualifies. Daily pooled learners are recomputed with `count(distinct person_id)` before suppression.

Dependent scores and text conclusions are withheld when their count inputs are hidden. No query contains a semicolon. Records fail closed before 90,000 serialized bytes, including JSON text escaping and UUID-keyed Tables cells. Snapshot markers remove stale records retained by keyed imports. Existing table definitions and schemas are unchanged. The previous packed `agg_sg_skills_learning` remains unchanged: its broad suppression and larger record guard do not meet this slice's required contract, so the native view does not use it as a compatibility fallback.

## Synthetic screenshots

Overlapping readiness supply/demand pools lack matching base memberships in the approved rollup. Those pooled fields remain withheld. They are not replaced with sums of overlapping people or job postings. Risk, adjacency, evidence and daily-learning pools use distinct base memberships where available.

Both previews render actual source/native components against shared invented fixtures. Every image has a visible synthetic-data banner. Captures use 1440px and 390px CSS widths, with a tall viewport to show the panels. They do not certify authenticated access or production figures. The frozen source was not installed, edited or imported.

| Shared tab         | Source 1440                             | Native 1440                             | Source 390                             | Native 390                             |
| ------------------ | --------------------------------------- | --------------------------------------- | -------------------------------------- | -------------------------------------- |
| Capability Review  | [Source](source-capability-1440.png)    | [Native](native-capability-1440.png)    | [Source](source-capability-390.png)    | [Native](native-capability-390.png)    |
| Readiness Snapshot | [Source](source-readiness-1440.png)     | [Native](native-readiness-1440.png)     | [Source](source-readiness-390.png)     | [Native](native-readiness-390.png)     |
| Demand-Supply      | [Source](source-demand-supply-1440.png) | [Native](native-demand-supply-1440.png) | [Source](source-demand-supply-390.png) | [Native](native-demand-supply-390.png) |
| Learning Signals   | [Source](source-learning-1440.png)      | [Native](native-learning-1440.png)      | [Source](source-learning-390.png)      | [Native](native-learning-390.png)      |
| FDE                | [Source](source-fde-1440.png)           | [Native](native-fde-1440.png)           | [Source](source-fde-390.png)           | [Native](native-fde-390.png)           |

## Verification and boundaries

The final local browser run captured 24 full-page images, with no page errors or document overflow. It includes both widths for each shared tab and separate Skills Gap/Reskilling route captures: [Skills Gap 1440](native-skills-gap-1440.png), [Skills Gap 390](native-skills-gap-390.png), [Reskilling 1440](native-reskilling-1440.png), [Reskilling 390](native-reskilling-390.png). T3 preview snapshots timed out twice; these final captures used a local isolated Chrome browser.

Local checks and logs are reported separately from supervisor verification in the task handoff. Independent review found a proficiency subtraction leak and duplicate pooled daily learner counts. Both now have focused PGlite regressions.

Whole-frontend lint has unchanged artifacts/onboarding errors and icon warnings. The i18n guard has 46 existing component-gallery findings. These are not changes in this slice. No full application suite was run locally.

No live import, deployment, publishing, merge, auth change, permission change, server change, schema migration, client record or per-viewer entitlement implementation is included. A supervisor has not rerun these checks or reconciled live figures. New table data remains unimported.
