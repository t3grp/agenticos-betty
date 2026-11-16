import type { PlanningModule } from "./planning";

export type PlanningPanel = {
  id: string;
  slice: string;
  tabs: readonly string[];
  metric?: string;
  period?: string;
  reason?: "excluded" | "producer";
};
export const PLANNING_TABS: Record<PlanningModule, readonly string[]> = {
  automation: ["headcount-atp", "reinvention-partners", "attrition", "lever-owners"],
  scenario: ["programme", "headcount-model"],
  jtbd: ["overview", "fy27", "fy28"],
};
export const PLANNING_PANELS: Record<PlanningModule, PlanningPanel[]> = {
  automation: [
    // i18n-exempt: Imported ATP metric predicate, not UI copy.
    { id: "affordable", slice: "atpKpis", tabs: ["headcount-atp"], metric: "Ending FTE" },
    { id: "ceiling", slice: "bridge", tabs: ["headcount-atp"] },
    { id: "bridge", slice: "none", tabs: ["headcount-atp"], reason: "producer" },
    { id: "partnerFte", slice: "partnerFte", tabs: ["reinvention-partners"] },
    { id: "attrition", slice: "partnerAttrition", tabs: ["attrition"] },
    { id: "leverOwners", slice: "none", tabs: ["lever-owners"], reason: "excluded" },
    { id: "leverMix", slice: "levers", tabs: [] },
    { id: "joinerFlow", slice: "joinerFlow", tabs: [] },
    { id: "inflow", slice: "joinerFlow", tabs: [] },
    // i18n-exempt: Imported ATP metric predicate, not UI copy.
    { id: "outflow", slice: "exitMix", tabs: [] },
  ],
  scenario: [
    { id: "scenarioKpis", slice: "scenarioKpis", tabs: ["headcount-model"] },
    { id: "strategy", slice: "none", tabs: ["programme"], reason: "excluded" },
    { id: "business", slice: "none", tabs: ["programme"], reason: "excluded" },
    { id: "plan", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "clientAsks", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "skillsNeeded", slice: "skillsNeeded", tabs: ["programme"] },
    { id: "bigBets", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "positioning", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "split", slice: "levers", tabs: ["programme"] },
    { id: "skillDrill", slice: "skillsNeeded", tabs: ["programme"] },
    { id: "tracker", slice: "none", tabs: ["programme"], reason: "producer" },
    { id: "swot", slice: "none", tabs: ["headcount-model"], reason: "producer" },
    { id: "candidateCoverage", slice: "candidateCoverage", tabs: ["headcount-model"] },
    { id: "outcomeFlow", slice: "scenarioContributions", tabs: ["headcount-model"] },
    { id: "fulfillment", slice: "scenarioFulfillment", tabs: ["headcount-model"] },
    { id: "quadrant", slice: "scenarioDemand", tabs: ["headcount-model"] },
    { id: "budget", slice: "none", tabs: ["headcount-model"], reason: "producer" },
    { id: "futurePyramid", slice: "scenarioPyramid", tabs: ["headcount-model"] },
  ],
  jtbd: [
    { id: "themeMap", slice: "themeMap", tabs: [] },
    { id: "themePipeline", slice: "pipelineThemes", tabs: ["overview", "fy27"], period: "FY27" },
    // i18n-exempt: Imported reference period predicate, not UI copy.
    { id: "themePipelineBeyond", slice: "pipelineThemes", tabs: ["fy28"], period: "FY28 & beyond" },
    { id: "domainSkills", slice: "none", tabs: [], reason: "producer" },
    { id: "priorityPeople", slice: "none", tabs: [], reason: "producer" },
    { id: "themeCards", slice: "none", tabs: [], reason: "excluded" },
  ],
};
