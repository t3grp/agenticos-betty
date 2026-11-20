/** Synthetic aggregate values only, shared by source/native acceptance captures. */
import type { BettyRow } from "./tables-source";
import type { ReadinessSlice } from "./readiness";

export const READINESS_SOURCE_FIXTURES: Record<ReadinessSlice, Record<string, unknown>[]> = {
  dashboard_skills_readiness_rollup: [
    {
      // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      skill_name: "Synthetic cloud",
      capability_key: "synthetic-cloud",
      people_count: 120,
      mapped_supply: 120,
      specialist_supply: 30,
      market_demand: 180,
      learning_support: 25,
      low_signal_count: 10,
      validated_supply: 90,
      available_supply: 75,
      readiness_score: 66.7,
      ready_depth: 85.5,
      demand_gap: 60,
      confidence_score: 80,
      evidence_confidence_score: 80,
      evidence_freshness_days: 18,
      target_readiness_score: 85,
      readiness_gap: -18.3,
      build_capacity_score: 70,
      buy_market_supply_score: 60,
      borrow_partner_score: 55,
      rent_vendor_score: 40,
      proficiency_level: "Advanced",
      specialisation_status: "specialist",
      readiness_scope: "included",
      classification_status: "mapped",
      classification_confidence: 0.9,
      classification_rule_version: "synthetic-v1",
      sort_order: 1,
    },
    {
      // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      skill_name: "Synthetic data",
      capability_key: "synthetic-data",
      people_count: 90,
      mapped_supply: 90,
      specialist_supply: 25,
      market_demand: 100,
      learning_support: 20,
      low_signal_count: 8,
      validated_supply: 70,
      available_supply: 60,
      readiness_score: 90,
      ready_depth: 65,
      demand_gap: 10,
      confidence_score: 85,
      evidence_confidence_score: 85,
      evidence_freshness_days: 20,
      target_readiness_score: 80,
      readiness_gap: 10,
      build_capacity_score: 65,
      buy_market_supply_score: 55,
      borrow_partner_score: 50,
      rent_vendor_score: 35,
      proficiency_level: "Advanced",
      specialisation_status: "specialist",
      readiness_scope: "included",
      classification_status: "mapped",
      classification_confidence: 0.9,
      classification_rule_version: "synthetic-v1",
      sort_order: 2,
    },
    {
      // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      skill_name: "Synthetic security",
      capability_key: "synthetic-security",
      people_count: 70,
      mapped_supply: 70,
      specialist_supply: 20,
      market_demand: 100,
      learning_support: 15,
      low_signal_count: 5,
      validated_supply: 55,
      available_supply: 40,
      readiness_score: 70,
      ready_depth: 45,
      demand_gap: 30,
      confidence_score: 75,
      evidence_confidence_score: 75,
      evidence_freshness_days: 15,
      target_readiness_score: 80,
      readiness_gap: -10,
      build_capacity_score: 60,
      buy_market_supply_score: 50,
      borrow_partner_score: 45,
      rent_vendor_score: 30,
      proficiency_level: "Advanced",
      specialisation_status: "specialist",
      readiness_scope: "included",
      classification_status: "mapped",
      classification_confidence: 0.9,
      classification_rule_version: "synthetic-v1",
      sort_order: 3,
    },
  ],
  agg_career_level_readiness: [
    { band: "Manager", people: 60, ready_depth: 42.5, depth_per_person: 0.71 },
    { band: "Consultant", people: 90, ready_depth: 58, depth_per_person: 0.64 },
  ],
  agg_skill_breadth: [
    { bucket: "1", people: 75 },
    { bucket: "2", people: 45 },
    { bucket: "3-5", people: 30 },
  ],
  // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  agg_capability_adjacency: [{ source: "Synthetic cloud", target: "Synthetic data", people: 25 }],
  agg_skills_at_risk: [
    {
      // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      capability: "Synthetic cloud",
      capability_key: "synthetic-cloud",
      at_risk_people: 120,
      roster_exited: 10,
      terminated_12m: 8,
      at_risk_depth: 12.5,
    },
  ],
  dashboard_learning_capability_rollup: [
    // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    { capability_category: "Synthetic cloud", enrolment_count: 40 },
    // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    { capability_category: "Synthetic data", enrolment_count: 30 },
  ],
  agg_learning_completion_daily: [
    { completion_day: "2026-11-01", completions: 20, distinct_learners: 15, total_hours: 24 },
    { completion_day: "2026-11-02", completions: 15, distinct_learners: 12, total_hours: 18 },
  ],
  agg_learning_completion_coverage: [
    {
      min_date: "2026-11-01",
      max_date: "2026-11-02",
      total_completions: 35,
      total_distinct_learners: 22,
    },
  ],
  agg_evidence_source_mix: [
    { evidence_type: "assessed", people: 85 },
    { evidence_type: "self_reported", people: 65 },
  ],
};

export const READINESS_TABLE_FIXTURES: BettyRow[] = Object.entries(
  READINESS_SOURCE_FIXTURES,
).flatMap(([slice_key, rows]) =>
  rows.map((payload, index) => ({
    country_code: "SG",
    sector_scope: "all",
    slice_key,
    row_key: `${slice_key}-${index}`,
    payload: JSON.stringify(payload),
    withheld: false,
    snapshot_at: "2026-11-16T00:00:00Z",
    scope_marker: false,
  })),
);

/** Synthetic pillar rule outcomes (migration 130 view shape). */
export const READINESS_PILLAR_OUTCOME_ROWS: BettyRow[] = [
  {
    country_code: "SG",
    capability_key: "synthetic-cloud",
    capability_name: "Synthetic cloud", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    pillar_key: "functional",
    readiness_score: 66,
    target_readiness_score: 85,
    market_demand: 180,
    mapped_supply: 120,
    expert_plus: 12,
    bench: 20,
    action: "Train",
    rule_key: "train-bench",
    reason: "Bench covers the gap; readiness below target.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    override_applied: false,
    is_draft: false,
  },
  {
    country_code: "SG",
    capability_key: "synthetic-data",
    capability_name: "Synthetic data", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    pillar_key: "functional",
    readiness_score: 90,
    target_readiness_score: 80,
    market_demand: 100,
    mapped_supply: 90,
    expert_plus: 20,
    bench: 5,
    action: "On track", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    rule_key: "on-track",
    reason: "Readiness above target.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    override_applied: false,
    is_draft: false,
  },
  {
    country_code: "SG",
    capability_key: "synthetic-security",
    capability_name: "Synthetic security", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    pillar_key: "industry",
    readiness_score: 40,
    target_readiness_score: 80,
    market_demand: 200,
    mapped_supply: 30,
    expert_plus: 2,
    bench: 1,
    action: "Hire",
    rule_key: "hire-demand",
    reason: "Demand outruns supply; bench cannot cover it.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    override_applied: true,
    is_draft: true,
  },
  {
    country_code: "SG",
    capability_key: "synthetic-unassigned",
    capability_name: "Synthetic unassigned", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    pillar_key: "",
    readiness_score: null,
    target_readiness_score: 70,
    market_demand: 10,
    mapped_supply: 5,
    expert_plus: 0,
    bench: 0,
    action: "Not assessed", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    rule_key: "not-assessed",
    reason: "",
    override_applied: false,
    is_draft: false,
  },
];

export const READINESS_PILLAR_ROWS: BettyRow[] = [
  {
    pillar_key: "industry",
    label: "Industry",
    description: "Industry capabilities.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    sort_order: 1,
  }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  {
    pillar_key: "functional",
    label: "Functional",
    description: "Functional capabilities.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    sort_order: 2,
  }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  {
    pillar_key: "delivery",
    label: "Delivery",
    description: "Delivery capabilities.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    sort_order: 3,
  }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  { pillar_key: "client", label: "Client", description: "Client capabilities.", sort_order: 4 }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  {
    pillar_key: "commercial",
    label: "Commercial",
    description: "Commercial capabilities.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    sort_order: 5,
  }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  {
    pillar_key: "early_career",
    label: "Early career pipeline", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    description: "Early career pipeline.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
    sort_order: 6,
  }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
];

export const READINESS_PILLAR_SETTING_ROWS: BettyRow[] = [
  {
    setting_key: "train_readiness_min",
    setting_value: "50",
    unit: "score",
    rule_group: "train",
    description: "Minimum readiness for a Train call.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  },
  {
    setting_key: "at_risk_readiness_max",
    setting_value: "40",
    unit: "score",
    rule_group: "at-risk",
    description: "Maximum readiness for an At risk call.", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  },
];

/** Synthetic workbook-diagnostics payload for the exploration gallery. */
export const READINESS_EXPLORATION_PAYLOAD = {
  snapshotDate: "2026-11-01",
  chartGroups: [
    {
      id: "skills",
      title: "Skills exploration", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      charts: [
        {
          id: "top-skills",
          title: "Top skills", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
          rows: [
            { label: "Synthetic cloud", count: 120, percent: 60 }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
            { label: "Synthetic data", count: 90, percent: 45 }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
            { label: "Unmapped", count: 5, percent: 2 },
          ],
        },
        {
          id: "record-volume",
          title: "Record volume by sheet", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
          rows: [{ label: "Sheet one", count: 500 }], // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
        },
      ],
    },
    {
      id: "learning",
      title: "Learning exploration", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
      charts: [
        {
          id: "top-courses",
          title: "Top courses", // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
          rows: [{ label: "Synthetic course", count: 40 }], // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
        },
      ],
    },
    { id: "empty", title: "Empty group", charts: [] }, // i18n-exempt: synthetic source labels used only in tests and acceptance captures.
  ],
};
