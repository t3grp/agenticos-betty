import type {
  BettyBootstrapResponse,
  BettyCountryCode,
  BettyProfileResponse,
  BettySectorScope,
} from "./types";

/**
 * Synthetic fixtures for the Betty Executive module. They are the opt-in source:
 * served only when NEXT_PUBLIC_BETTY_DATA_SOURCE=fixture; the default reads Tables.
 *
 * Every number and string here is invented. No client data. Shapes follow
 * ./types.ts, which follows betty-next's bootstrap and profile responses.
 */

const SOURCE_HEADCOUNT: Record<BettyCountryCode, number> = {
  SG: 12400,
  TH: 8100,
  MY: 6300,
  ID: 9700,
};

/** Share of the country's headcount each sector filter covers in this fixture. */
const SECTOR_SHARE: Record<BettySectorScope, number> = {
  all: 1,
  hps: 0.4,
  mnc: 0.35,
  big: 0.25,
};

const SCOPED_RATIO = 0.955;

const FIXTURE_INSIGHTS = [
  {
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    headline: "Fixture insight A: demand outpaces the scoped pipeline",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    evidence: "Synthetic evidence line for layout testing.",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    recommendation: "Synthetic recommended action for layout testing.",
    confidence: "High",
    reviewState: "Approved",
    rbacScope: "fixture",
    provenance: "fixture-a",
  },
  {
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    headline: "Fixture insight B: one capability cluster is thin",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    evidence: "Synthetic evidence line for layout testing.",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    recommendation: "Synthetic recommended action for layout testing.",
    confidence: "Medium",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    reviewState: "Pending review",
    rbacScope: "fixture",
    provenance: "fixture-b",
  },
  {
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    headline: "Fixture insight C: reskilling window opens next quarter",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    evidence: "Synthetic evidence line for layout testing.",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    recommendation: "Synthetic recommended action for layout testing.",
    confidence: "Low",
    // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
    reviewState: "Pending review",
    rbacScope: "fixture",
    provenance: "fixture-c",
  },
] as const;

function round(value: number) {
  return Math.round(value);
}

export function fixtureBootstrap(
  country: BettyCountryCode,
  sector: BettySectorScope,
): BettyBootstrapResponse {
  const source = round(SOURCE_HEADCOUNT[country] * SECTOR_SHARE[sector]);
  const scoped = round(source * SCOPED_RATIO);
  const excluded = source - scoped;
  const insights = FIXTURE_INSIGHTS.map((item) => ({
    ...item,
    evidenceSummary: item.evidence,
    recommendedAction: item.recommendation,
  }));
  return {
    module: "bootstrap",
    data: {
      // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
      dataSource: { type: "fixture", label: "Synthetic fixture data" },
      scope: {
        countries: [
          {
            countryCode: country,
            country: country,
            mode: "fixture",
            defaultScope: "fixture scope basis",
            sourceHeadcount: source,
            scopedHeadcount: scoped,
            excludedHeadcount: excluded,
            // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
            explanation: `Fixture: ${scoped} of ${source} synthetic records in scope.`,
          },
        ],
        defaultCountry: country,
        filterModel: {
          country: "country default scope is applied before other filters",
          // i18n-exempt: synthetic fixture copy, shown only when BETTY_DATA_SOURCE is fixture; replaced by the live payload
          industryCluster: "Betty MNC / HMPS / BIG mapping preserves raw Industry fields",
          workerType: "employee headcount and contingent workforce are split",
        },
      },
      filters: {
        country: [country],
        industryCluster: [],
        workerType: [],
      },
      insights,
      pendingReviewCount: FIXTURE_INSIGHTS.filter(
        (item) => !item.reviewState.toLowerCase().includes("approved"),
      ).length,
    },
    meta: {
      country,
      generatedAt: new Date().toISOString(),
      source: "fixture",
    },
  };
}

/** The m1 chart ids from betty-next's BETTY_DASHBOARD_CHART_REGISTRY, all visible by default. */
const M1_CHART_IDS = [
  "m1-business-strategy",
  "m1-strategy-moves",
  "m1-hps-cluster",
  "m1-strategic-takeaways",
  "m1-market-signals",
  "m1-focus",
  "m1-market-pressure",
  "m1-decision-horizon",
  "m1-outcome-citations",
  "m1-skill-implications",
] as const;

export function fixtureProfile(): BettyProfileResponse {
  return {
    profile: {
      schemaVersion: "dashboard-layout-v1",
      actorIdentifier: "fixture-actor",
      profileName: "default",
      moduleId: "m1",
      layoutItems: M1_CHART_IDS.map((chartId, index) => ({
        chartId,
        title: chartId,
        description: "",
        visible: true,
        x: 0,
        y: index * 8,
        w: 12,
        h: 8,
      })),
    },
    storageStatus: "default",
    chartDefinitions: [],
  };
}
