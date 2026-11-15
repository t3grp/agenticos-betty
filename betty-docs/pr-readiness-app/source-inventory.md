# /readiness source inventory (M3 Skills Readiness)

Source: `t3grp/Betty` `betty-next` at `a62994725d609342a580dde06ed108c5a2e61f61`, read only.
Files: `components/betty/modules/skills-readiness-preboardui.tsx` (693 lines), `m2-m3-readiness-view-model.ts`,
`shared/m3-readiness-helpers.ts`, `shared/readiness-pillars-panel.tsx`, `data/dashboard-routes.ts` (`readiness: "/readiness"`).

## Tabs and panels

| Tab | Panels (chart-card titles) | Data fields read |
|---|---|---|
| hero | Four decision stats (`gatedStats`); title counts measured and below-target capabilities | `skills.stats` |
| readiness | Workforce readiness radar; Capability gap to target; Gap to target by capability family; Family readiness against target; Supply vs demand pressure | `skills.readinessRadar`, `skills.ap27CapabilityGaps`, `skills.readinessPillars` |
| capability | Role family comparison; Job postings and person-skill records by skill cluster; Capability depth and risk; Capability composition; Specialist bench depth; Peer market benchmark; Evidence confidence and freshness; Readiness by career band; Skill breadth distribution; Capability adjacency; Skills at risk; Evidence source mix; Current workforce skills inventory; Current specialisation inventory; Learning records inventory; Out-of-scope skill signals; Skill to capability flow; Capability evidence and availability | `skillComparisonRows`, `criticalGapRows`, `capabilityDepthRows`, `readinessFlowRows`, `capabilityCompositionTree`, `specialistConcentrationRows`, `peerCountryRows`, `peerCapabilityRows`, `evidenceConfidenceRows`, `careerLevelReadinessRows`, `skillBreadthRows`, `skillsAtRiskRows`, `evidenceSourceMixRows`, `capabilityAdjacencyRows`, `outOfScopeRows`, `capabilityProficiencyRows`, `availabilityRows`, `capabilityScopeMatrix`, `evidenceQualityRows` |
| demandSupply | Demand-supply decision field; Intervention feasibility | `quadrantRows`, `interventionFeasibilityRows` |
| learning | Learning coverage mix; Validation checkpoints | `learningCapabilityRows`, `validationRows`, `learningContributionsCalendar` |
| exploration | Skills exploration; Learning exploration (workbook diagnostics, shown only when rows exist) | `workbookDiagnostics.skillsSpecialisations`, `workbookDiagnostics.learningInsights` |
| fde | Forward Deployed Engineer capability: static "Planned" state, no data | none |

Other source rules to keep: a target with no readiness score reads "Not measured" and stays off the radar, never 0;
the exploration tab appears only with rows; the Learning tab is the only home for learning rows on the capability tab.

## What the App renderer must do with this
- Each panel either renders from an aggregate binding or shows "Pending" with the reason. Real zeros stay zeros.
- No raw person rows, no per-user entitlement.
- The full source has about 35 data fields and about 40 charts. This batch maps only what the agreed aggregate
  emits; everything else is listed as pending in the PR description, not silently dropped.
