import type { ReadinessData, ReadinessRow } from "./readiness";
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
/** Source M3 tab order (m2-m3-readiness-view-model.ts): exploration is offered only when it has rows. */
export const READINESS_TABS = [
  "capability",
  "readiness",
  "demandSupply",
  "learning",
  "exploration",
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
  exploration: [],
  fde: [],
};

const byId = (tab: ReadinessTab, id: string): ReadinessPanel =>
  READINESS_PANELS[tab].find((panel) => panel.id === id)!;

/**
 * Skills-gap view panels (source M3, demand/supply quadrant first as its own
 * section, then gap-to-target, breadth, adjacency, risk and evidence). The
 * quadrant itself is not a panel: it ranks top 8 then displays top 5.
 */
export const SKILLS_GAP_PANELS: ReadinessPanel[] = [
  byId("readiness", "gap"),
  byId("capability", "breadth"),
  byId("capability", "adjacency"),
  byId("capability", "risk"),
  byId("capability", "evidence"),
];

/**
 * Reskilling view panels: intervention feasibility (build/buy/borrow/rent),
 * readiness by career band, learning coverage + contributions, skills at risk.
 * The pillar rule actions render above these as the transition pathways.
 */
export const RESKILLING_PANELS: ReadinessPanel[] = [
  byId("demandSupply", "intervention"),
  byId("capability", "career"),
  byId("learning", "coverage"),
  byId("learning", "calendar"),
  byId("capability", "risk"),
];

/** A capability's totals repeat on proficiency rows; never sum those totals. */
export function capabilities(rows: ReadinessRow[]): ReadinessRow[] {
  return Array.from(
    new Map(
      rows.map((row) => [
        row.values._pooled === true
          ? row.key
          : String(row.values.capability_key ?? row.values.skill_name),
        row,
      ]),
    ).values(),
  );
}

/**
 * Rows for one panel: out-of-scope panels read only out-of-scope rows, the
 * readiness rollup reads the included rows, other slices read their own
 * slice, and only rows carrying at least one of the panel's metrics render.
 */
export function selectReadinessPanelRows(
  data: ReadinessData,
  panel: ReadinessPanel,
): ReadinessRow[] {
  const included = data.slices.dashboard_skills_readiness_rollup.filter(
    (row) => row.values.readiness_scope !== "out_of_scope",
  );
  const sourceRows = panel.outOfScope
    ? data.slices.dashboard_skills_readiness_rollup.filter(
        (row) => row.values.readiness_scope === "out_of_scope",
      )
    : panel.slice === "dashboard_skills_readiness_rollup"
      ? included
      : data.slices[panel.slice];
  const source = sourceRows.filter((row) =>
    panel.metrics.some((metric) => Object.hasOwn(row.values, metric.field)),
  );
  return panel.capabilities ? capabilities(source) : source;
}

/** Rows of every panel of a tab that has at least one row, in panel order. */
export function selectReadinessTabPanels(
  data: ReadinessData,
  tab: ReadinessTab,
): { panel: ReadinessPanel; rows: ReadinessRow[] }[] {
  return READINESS_PANELS[tab]
    .map((panel) => ({ panel, rows: selectReadinessPanelRows(data, panel) }))
    .filter(({ rows }) => rows.length > 0);
}
