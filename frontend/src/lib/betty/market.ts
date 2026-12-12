import { z } from "zod";
import { latestLandscapeSnapshot } from "./landscape";
import type { BettyScope } from "./scope";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

export type MarketModule = "market" | "pipeline" | "clients" | "ddss-sea";
export type MarketRow = { key: string; values: Record<string, unknown>; withheld: boolean };
export type MarketData = {
  slices: Record<string, MarketRow[]>;
  snapshot: string | null;
  competitorSnapshot?: string | null;
};
export const CLIENT_AGGREGATE_SLICES = [
  "postingKpis",
  "companySectorSplit",
  "sectorPulse",
] as const;
const MARKET_ROW_COLUMNS = [
  "country_code",
  "sector_scope",
  "slice_key",
  "row_key",
  "payload",
  "withheld",
  "snapshot_at",
  "scope_marker",
];
const payloadSchema = z.record(z.string(), z.unknown());
export const emptyMarket = (): MarketData => ({ slices: {}, snapshot: null });

async function readCompetitorRows(country: string): Promise<BettyRow[]> {
  try {
    const rows: BettyRow[] = [];
    for (let skip = 0; skip <= 10_000; skip += 100) {
      const page = await readBettyRows("agg_market_native", {
        columns: MARKET_ROW_COLUMNS,
        filters: [
          { column: "country_code", op: "eq", value: country },
          { column: "sector_scope", op: "eq", value: "all" },
          { column: "slice_key", op: "in", value: ["__scope__", "competitorWatch"] },
        ],
        limit: 100,
        skip,
      });
      rows.push(...page);
      if (page.length < 100) return rows;
    }
  } catch (error) {
    if (
      error instanceof BettyTableError &&
      /is not in AgenticOS Tables|has no column/.test(error.message)
    )
      return [];
    throw error;
  }
  // i18n-exempt: diagnostic exception displayed through the translated loading error.
  throw new BettyTableError("Competitor aggregate exceeds Tables paging bound");
}

/** Scope markers remove records retained by keyed imports, including an empty new snapshot. */
export function buildMarketData(rows: BettyRow[], country: string): MarketData {
  const scoped = rows.filter((row) => row.country_code === country);
  const data = emptyMarket();
  data.snapshot =
    scoped
      .map((row) => String(row.snapshot_at ?? ""))
      .sort()
      .at(-1) || null;
  for (const row of latestLandscapeSnapshot(scoped)) {
    const slice = String(row.slice_key);
    const raw = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
    const values = { country_code: country, ...payloadSchema.parse(raw) };
    (data.slices[slice] ??= []).push({
      key: String(row.row_key),
      values,
      withheld: row.withheld === true,
    });
  }
  if (data.slices.competitorWatch) {
    data.slices.competitorWatch = data.slices.competitorWatch.map((row) => {
      if (marketNumber(row, "demand_overlap_count", true) !== null) return row;
      const withheldFields = Array.isArray(row.values._withheld_fields)
        ? row.values._withheld_fields.filter(
            (field): field is string => typeof field === "string",
          )
        : [];
      return {
        ...row,
        values: {
          ...row.values,
          _withheld_fields: [
            ...new Set([...withheldFields, "demand_overlap_count", "talent_flow_share"]),
          ],
        },
      };
    });
  }
  if (data.slices.glassdoorSegments)
    data.slices.glassdoorTenure = data.slices.glassdoorSegments.filter(
      (row) => row.values.segment === "current" || row.values.segment === "former",
    );
  const allReviews = (data.slices.glassdoorSegments ?? []).find(
    (row) => row.values.segment === "all",
  );
  if (allReviews) {
    data.slices.talentSentiment = [
      ...(data.slices.sentiment ?? []),
      {
        ...allReviews,
        key: "glassdoor-overall",
        values: { ...allReviews.values, _label_key: "fields.overall_avg" },
      },
    ];
    data.slices.sentimentSummaries = [
      "work_life_balance",
      "culture_and_values",
      "diversity_and_inclusion",
      "career_opportunities",
      "compensation_and_benefits",
      "senior_leadership",
    ]
      .map((field) => ({
        key: field,
        withheld: false,
        values: {
          metric_key: `${field}_avg`,
          score: allReviews.values[`${field}_avg`],
          rating_count: allReviews.values[`${field}_count`],
          _withheld_fields: marketWithheld(allReviews, `${field}_count`)
            ? ["score", "rating_count"]
            : [],
        },
      }))
      .sort((left, right) => Number(right.values.score ?? -1) - Number(left.values.score ?? -1));
  } else if (data.slices.sentiment) data.slices.talentSentiment = data.slices.sentiment;
  const sources = data.slices.sourceConfidence ?? [];
  const complete =
    sources.length > 0 &&
    sources.every(
      (row) =>
        marketNumber(row, "posting_count", true) !== null &&
        marketNumber(row, "source_confidence") !== null,
    );
  const total = complete
    ? sources.reduce((sum, row) => sum + marketNumber(row, "posting_count", true)!, 0)
    : 0;
  const confidence =
    total > 0
      ? sources.reduce(
          (sum, row) =>
            sum +
            marketNumber(row, "posting_count", true)! * marketNumber(row, "source_confidence")!,
          0,
        ) / total
      : null;
  if (confidence !== null)
    data.slices.signalConfidence = [
      {
        key: "confidence",
        withheld: false,
        values: { confidence_score: Math.round(confidence * 100), posting_count: total },
      },
    ];
  if (data.slices.sectorPulse?.some((row) => Object.hasOwn(row.values, "posting_count")))
    data.slices.intelligenceDigest = data.slices.sectorPulse
      .sort((a, b) => Number(b.values.posting_count) - Number(a.values.posting_count))
      .slice(0, 8)
      .map((row) => {
        const count = marketNumber(row, "posting_count", true);
        const sector = String(row.values.priority_sector ?? "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
        const action = [
          "",
          "other",
          "others",
          "unclassified",
          "unmapped",
          "not mapped",
          "unknown",
        ].includes(sector)
          ? "notRanked"
          : count === null
            ? "unavailable"
            : count === 0
              ? "hold"
              : confidence !== null && confidence < 0.5
                ? "validateSources"
                : count >= 25
                  ? "prioritize"
                  : count >= 10
                    ? "investigate"
                    : "watch";
        return {
          ...row,
          values: {
            ...row.values,
            confidence_score: confidence === null ? null : Math.round(confidence * 100),
            suggested_action: action,
          },
        };
      });
  return data;
}

/** These sources have no sector producer. Refuse sector views rather than substituting country totals. */
export async function fetchBettyMarket(
  moduleId: MarketModule,
  scope: BettyScope,
): Promise<MarketData> {
  if (scope.sector !== "all") return emptyMarket();
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows(
      moduleId === "ddss-sea" ? "agg_ddss_native" : "agg_market_native",
      {
        columns: [
          "country_code",
          "sector_scope",
          "slice_key",
          "row_key",
          "payload",
          "withheld",
          "snapshot_at",
          "scope_marker",
        ],
        filters: [
          { column: "sector_scope", op: "eq", value: "all" },
          ...(moduleId === "clients"
            ? [
                {
                  column: "slice_key",
                  op: "in" as const,
                  value: ["__scope__", ...CLIENT_AGGREGATE_SLICES],
                },
              ]
            : []),
        ],
        limit: 100,
        skip,
      },
    );
    rows.push(...page);
    if (page.length < 100) {
      const data = buildScopedMarketData(rows, scope.country, moduleId);
      if (moduleId === "ddss-sea") {
        const competitorRows = await readCompetitorRows(scope.country);
        const competitorData = buildMarketData(competitorRows, scope.country);
        data.competitorSnapshot = competitorData.snapshot;
        data.slices.competitorWatch = competitorData.slices.competitorWatch ?? [];
      }
      return data;
    }
  }
  // i18n-exempt: diagnostic exception displayed through the translated loading error.
  throw new BettyTableError("Market aggregate exceeds Tables paging bound");
}

/** Country comparisons keep each country's own snapshot; the global source stays aggregate-only. */
export function buildScopedMarketData(
  rows: BettyRow[],
  country: string,
  moduleId: MarketModule,
): MarketData {
  const data = buildMarketData(
    moduleId === "clients"
      ? rows.filter(
          (row) =>
            row.scope_marker === true ||
            (CLIENT_AGGREGATE_SLICES as readonly string[]).includes(String(row.slice_key)),
        )
      : rows,
    country,
  );
  if (moduleId === "clients") {
    data.slices = Object.fromEntries(
      Object.entries(data.slices).filter(([slice]) =>
        (CLIENT_AGGREGATE_SLICES as readonly string[]).includes(slice),
      ),
    );
  }
  if (moduleId === "market" || moduleId === "pipeline") {
    data.slices.glassdoorBenchmark = ["SG", "TH", "ID"].flatMap((country) =>
      (buildMarketData(rows, country).slices.glassdoorSegments ?? [])
        .filter((row) => row.values.segment === "all")
        .map((row) => ({
          ...row,
          key: `${country}-${row.key}`,
          values: { ...row.values, country_code: country },
        })),
    );
    const globals = (data.slices.glassdoorGlobalBenchmark ?? [])
      .filter((row) => {
        const count = marketNumber(row, "review_count", true);
        const minimum = marketNumber(row, "min_reviews");
        return count !== null && minimum !== null && count >= minimum;
      })
      .sort((a, b) => Number(b.values.review_count) - Number(a.values.review_count))
      .slice(0, 12)
      .map((row) => ({
        ...row,
        key: `global-${row.key}`,
        values: { ...row.values, overall_count: row.values.review_count },
      }));
    data.slices.glassdoorBenchmark.push(...globals);
    data.slices.glassdoorComparisonQuarters = ["SG", "TH", "ID"].flatMap((country) =>
      (buildMarketData(rows, country).slices.glassdoorQuarters ?? []).map((row) => ({
        ...row,
        key: `${country}-${row.key}`,
        values: { ...row.values, country_code: country },
      })),
    );
  }
  return data;
}

export function marketWithheld(row: MarketRow, field: string): boolean {
  const fields = row.values._withheld_fields;
  return Array.isArray(fields) ? fields.includes(field) : row.withheld;
}

export type MarketDepthId =
  | "jobPostings"
  | "glassdoorReviews"
  | "talentFlowSentiment"
  | "signalQuality"
  | "dataGallery"
  | "sentimentWordCloud"
  | "marketOutlook"
  | "rawTables";
export type MarketDepthItem = { id: MarketDepthId; status: "present" | "pending" };

/**
 * Market depth vs the source M4 module. The first five items are present when
 * their aggregate slices are imported; the last three have an endpoint in the
 * source module (the sentiment word cloud, the market-outlook run and the
 * raw-tables read) and no Tables producer in BettyOS, so they stay pending —
 * never estimated. BettyOS has no route for any of the three.
 */
export function marketDepth(data: MarketData): MarketDepthItem[] {
  const has = (slice: string) => (data.slices[slice] ?? []).length > 0;
  const anySlice = Object.values(data.slices).some((rows) => rows.length > 0);
  return [
    { id: "jobPostings", status: has("postingKpis") ? "present" : "pending" },
    { id: "glassdoorReviews", status: has("glassdoorSegments") ? "present" : "pending" },
    {
      id: "talentFlowSentiment",
      status: has("talentFlow") || has("sentiment") ? "present" : "pending",
    },
    {
      id: "signalQuality",
      status: has("signalConfidence") || has("sectorReviewSignals") ? "present" : "pending",
    },
    { id: "dataGallery", status: anySlice ? "present" : "pending" },
    { id: "sentimentWordCloud", status: "pending" },
    { id: "marketOutlook", status: "pending" },
    { id: "rawTables", status: "pending" },
  ];
}

export function marketNumber(row: MarketRow, field: string, count = false): number | null {
  if (marketWithheld(row, field)) return null;
  const raw = row.values[field];
  if (raw == null || raw === "" || typeof raw === "boolean") return null;
  const value = Number(raw);
  return Number.isFinite(value) && (!count || value === 0 || value >= 5) ? value : null;
}
