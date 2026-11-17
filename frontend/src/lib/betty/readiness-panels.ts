import type { ReadinessSlice } from "./readiness";

type Metric = { field: string; unit: "count" | "decimal" | "percent" | "score" | "text" };
export type ReadinessPanel = {
  id: string;
  slice: ReadinessSlice;
  labels: string[];
  metrics: Metric[];
  capabilities?: boolean;
  outOfScope?: boolean;
};
const count = (field: string): Metric => ({ field, unit: "count" });
const decimal = (field: string): Metric => ({ field, unit: "decimal" });
const score = (field: string): Metric => ({ field, unit: "score" });
const readiness = "dashboard_skills_readiness_rollup";
const capability = (id: string, metrics: Metric[]): ReadinessPanel => ({
  id,
  slice: readiness,
  labels: ["skill_name"],
  metrics,
  capabilities: true,
});
export const READINESS_TABS = [
  "capability",
  "readiness",
  "demandSupply",
  "learning",
  "fde",
] as const;
export type ReadinessTab = (typeof READINESS_TABS)[number];
export const READINESS_PANELS: Record<ReadinessTab, ReadinessPanel[]> = {
  capability: [
    capability("composition", [count("mapped_supply")]),
    {
      id: "scopeMatrix",
      slice: readiness,
      labels: ["skill_name", "readiness_scope", "proficiency_level"],
      metrics: [
        count("people_count"),
        score("readiness_score"),
        score("evidence_confidence_score"),
      ],
    },
    capability("roleFamily", [count("mapped_supply"), count("market_demand")]),
    capability("depth", [decimal("ready_depth"), count("low_signal_count")]),
    capability("specialist", [count("specialist_supply"), count("mapped_supply")]),
    capability("confidence", [
      score("evidence_confidence_score"),
      decimal("evidence_freshness_days"),
    ]),
    {
      id: "career",
      slice: "agg_career_level_readiness",
      labels: ["band"],
      metrics: [count("people"), decimal("ready_depth"), decimal("depth_per_person")],
    },
    { id: "breadth", slice: "agg_skill_breadth", labels: ["bucket"], metrics: [count("people")] },
    {
      id: "adjacency",
      slice: "agg_capability_adjacency",
      labels: ["source", "target"],
      metrics: [count("people")],
    },
    {
      id: "risk",
      slice: "agg_skills_at_risk",
      labels: ["capability"],
      metrics: [
        count("at_risk_people"),
        count("roster_exited"),
        count("terminated_12m"),
        decimal("at_risk_depth"),
      ],
    },
    {
      id: "evidence",
      slice: "agg_evidence_source_mix",
      labels: ["evidence_type"],
      metrics: [count("people")],
    },
    {
      id: "flow",
      slice: readiness,
      labels: ["skill_name", "proficiency_level", "specialisation_status"],
      metrics: [count("people_count")],
    },
    capability("availability", [
      count("mapped_supply"),
      count("validated_supply"),
      count("specialist_supply"),
      score("evidence_confidence_score"),
      decimal("evidence_freshness_days"),
      score("confidence_score"),
    ]),
    {
      id: "outOfScope",
      slice: readiness,
      labels: ["skill_name", "proficiency_level"],
      metrics: [count("people_count"), { field: "classification_status", unit: "text" }],
      outOfScope: true,
    },
  ],
  readiness: [
    capability("radar", [score("readiness_score"), score("target_readiness_score")]),
    capability("gap", [
      score("readiness_score"),
      score("target_readiness_score"),
      decimal("gap_to_target"),
    ]),
    capability("pressure", [count("market_demand"), count("mapped_supply"), decimal("demand_gap")]),
  ],
  demandSupply: [
    capability("decision", [
      count("market_demand"),
      count("mapped_supply"),
      score("readiness_score"),
    ]),
    capability("intervention", [
      { field: "intervention_feasibility", unit: "text" },
      score("build_capacity_score"),
      score("buy_market_supply_score"),
      score("borrow_partner_score"),
      score("rent_vendor_score"),
      { field: "recommended_action", unit: "text" },
    ]),
  ],
  learning: [
    {
      id: "coverage",
      slice: "dashboard_learning_capability_rollup",
      labels: ["capability_category"],
      metrics: [
        { field: "capability_confidence", unit: "text" },
        { field: "capability_review_status", unit: "text" },
        count("enrolment_count"),
      ],
    },
    {
      id: "calendar",
      slice: "agg_learning_completion_daily",
      labels: ["completion_day"],
      metrics: [count("completions"), count("distinct_learners"), decimal("total_hours")],
    },
    {
      id: "learningTotals",
      slice: "agg_learning_completion_coverage",
      labels: ["min_date", "max_date"],
      metrics: [count("total_completions"), count("total_distinct_learners")],
    },
  ],
  fde: [],
};
