export type MarketMetric = {
  percentScale?: "rate" | "ratio";
  countField?: string;
  field: string;
  unit: "count" | "percent" | "score" | "number" | "days" | "signed";
};
export type MarketPanel = {
  /** False where no import fills the slice, so its gap is missing data and not a policy. */
  imported?: false;
  minimumCount?: number;
  id: string;
  slice: string;
  labels: string[];
  metrics: MarketMetric[];
  tabs: string[];
  /** The rows are bands with an order of their own, so the bars are not ranked. */
  ordered?: boolean;
};
/** What the Market overview draws. While all of it is withheld the page opens on Job Postings. */
export const OVERVIEW_SLICES = [
  "countryMetrics",
  "workforceTrend",
  "workforceLocations",
  "talentFlow",
  "competitorWatch",
  "sentiment",
  "tensionScores",
  "glassdoorCountries",
  "glassdoorSegments",
  "glassdoorEmployeeViews",
];

export const MARKET_TABS = [
  "overview",
  "reviews",
  "market",
  "postings",
  "quality",
  "data-gallery",
] as const;
export const DDSS_TABS = [
  "overview",
  "demand",
  "urgent",
  "tension",
  "competitor",
  "action",
] as const;
export const DDSS_PANELS: MarketPanel[] = [
  {
    id: "totals",
    slice: "totals",
    labels: ["country_code"],
    metrics: [
      {
        field: "demand_roles",
        unit: "count",
      },
      {
        field: "overdue_roles",
        unit: "count",
      },
      {
        field: "critical_roles",
        unit: "count",
      },
      {
        field: "high_roles",
        unit: "count",
      },
      {
        field: "mean_aging_days",
        unit: "days",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "statuses",
    slice: "gapFunnel",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "channels",
    slice: "channelCounts",
    labels: ["fulfillment_channel"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview", "action"],
  },
  {
    id: "pipeline",
    slice: "clusterGap",
    labels: ["skill_cluster"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "with_pipeline",
        unit: "count",
      },
      {
        field: "coverage_percent",
        unit: "percent",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "country",
    slice: "countryCounts",
    labels: ["country_code"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "priority",
    slice: "priorityCounts",
    labels: ["priority"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "clusters",
    slice: "skillHeatmap",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "gap_roles",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "pressure",
    slice: "sectorPulse",
    labels: ["cluster"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "gap_percent",
        unit: "percent",
      },
      {
        field: "priority_account_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "aging",
    slice: "agingPressure",
    ordered: true,
    labels: ["aging_band"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "quality",
    slice: "dataQuality",
    imported: false,
    labels: ["label"],
    metrics: [{ field: "value", unit: "count" }],
    tabs: ["overview"],
  },
  {
    id: "projections",
    slice: "projection",
    imported: false,
    labels: ["label"],
    metrics: [
      {
        field: "value",
        unit: "number",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "diagnostics",
    slice: "diagnostics",
    imported: false,
    labels: ["label"],
    metrics: [
      {
        field: "value",
        unit: "number",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "actions",
    slice: "actionSignals",
    labels: ["label"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["action"],
  },
  {
    id: "recruitingStatus",
    slice: "recruitingStatus",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "recruitingSkills",
    slice: "recruitingSkills",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "recruitingClients",
    slice: "recruitingClients",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "urgentStatus",
    slice: "urgentStatus",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentPriority",
    slice: "urgentPriority",
    labels: ["priority"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentSkills",
    slice: "urgentSkills",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentClients",
    slice: "urgentClients",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "hotspots",
    slice: "clientHotspots",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
      {
        field: "gap_roles",
        unit: "count",
      },
      {
        field: "aging_roles",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "clientPressure",
    slice: "priorityClients",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
      {
        field: "gap_roles",
        unit: "count",
      },
      {
        field: "aging_roles",
        unit: "count",
      },
    ],
    tabs: ["competitor"],
  },
  {
    id: "ddssPressure",
    slice: "skillDemand",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["tension"],
  },
  {
    id: "actionChannels",
    slice: "channelCounts",
    labels: ["fulfillment_channel"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["action"],
  },
];
