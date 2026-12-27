import type { PlanningModule } from "./planning";

export type PlanningPanel = {
  id: string;
  slice: string;
  tabs: readonly string[];
  /** Largest value first; without it the rows keep the order they are derived in. */
  ranked?: boolean;
  reason?: "excluded" | "producer" | "planned";
};
export const PLANNING_TABS: Record<PlanningModule, readonly string[]> = {
  automation: ["headcount-atp", "reinvention-partners", "attrition", "lever-owners"],
  scenario: ["programme", "headcount-model"],
  // Its tabs are the imported sections.
  jtbd: [],
};
export const PLANNING_PANELS: Record<PlanningModule, PlanningPanel[]> = {
  automation: [
    { id: "affordable", slice: "bridge", tabs: ["headcount-atp"] },
    { id: "plannedDetail", slice: "none", tabs: ["headcount-atp"] },
    { id: "partnerFte", slice: "partnerFte", tabs: ["reinvention-partners"] },
    { id: "attrition", slice: "partnerAttrition", tabs: ["attrition"] },
    { id: "leverOwners", slice: "none", tabs: ["lever-owners"] },
    { id: "leverMix", slice: "levers", tabs: [] },
  ],
  scenario: [
    { id: "strategy", slice: "none", tabs: ["programme"], reason: "excluded" },
    { id: "business", slice: "none", tabs: ["programme"], reason: "excluded" },
    { id: "plan", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "clientAsks", slice: "none", tabs: ["programme"], reason: "planned" },
    { id: "skillsNeeded", slice: "skillsNeeded", tabs: ["programme"] },
    { id: "bigBets", slice: "none", tabs: ["programme"], reason: "planned" },
    { id: "positioning", slice: "none", tabs: ["programme"], reason: "planned" },
    { id: "split", slice: "levers", tabs: ["programme"] },
    { id: "skillDrill", slice: "skillsNeeded", tabs: ["programme"] },
    { id: "tracker", slice: "none", tabs: ["programme"] },
    { id: "swot", slice: "none", tabs: ["headcount-model"], reason: "producer" },
    { id: "scenarioKpis", slice: "scenarioKpis", tabs: ["headcount-model"] },
    {
      id: "candidateCoverage",
      slice: "candidateCoverage",
      tabs: ["headcount-model"],
      ranked: true,
    },
    { id: "fulfillment", slice: "scenarioFulfillment", tabs: ["headcount-model"] },
    { id: "quadrant", slice: "scenarioDemand", tabs: ["headcount-model"], ranked: true },
    { id: "futurePyramid", slice: "scenarioPyramid", tabs: ["headcount-model"] },
  ],
  jtbd: [
    { id: "themePipeline", slice: "pipelineThemes", tabs: [] },
    { id: "themeDetail", slice: "none", tabs: [], reason: "producer" },
  ],
};
