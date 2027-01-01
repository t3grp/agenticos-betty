import { z } from "zod";
import { latestLandscapeSnapshot } from "./landscape";
import { isRemainder } from "./market-labels";
import { releasedSlices } from "./people-disclosure";
import type { BettyScope } from "./scope";
import { readBettyDdssMarket, type JobAdsReport, type JobSourceReport } from "@/lib/tables-api";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

export type MarketModule = "market" | "pipeline" | "clients" | "ddss-sea";
export type MarketRow = { key: string; values: Record<string, unknown>; withheld: boolean };
export type MarketData = {
  slices: Record<string, MarketRow[]>;
  snapshot: string | null;
  jobSources?: JobSourceReport | "loading" | "unavailable";
  /** Absent outside Singapore and Thailand and while loading. */
  jobAds?: JobAdsReport | "unavailable";
};
/** Whether any job site results arrived, as opposed to being off, loading or unavailable. */
export function hasWebsiteResults({ jobSources, jobAds }: MarketData): boolean {
  return (
    (typeof jobSources === "object" && jobSources.state === "ready") ||
    (typeof jobAds === "object" && jobAds.sites.some(({ ads }) => ads))
  );
}
/** Countries with a live employer-review import. */
export const REVIEW_COUNTRIES = ["SG", "TH", "ID"] as const;
const payloadSchema = z.record(z.string(), z.unknown());
export const emptyMarket = (): MarketData => ({ slices: {}, snapshot: null });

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
    // Sources whose confidence cannot be worked out are unproven, not trusted.
    data.slices.intelligenceDigest = buildDigest(
      data.slices.sectorPulse,
      sources.length > 0 ? (confidence ?? 0) : null,
    );
  return data;
}

const DIGEST_SECTORS = 7;

/** The largest real sectors, then one row for postings without a sector and one for pooled small groups. */
function buildDigest(rows: readonly MarketRow[], confidence: number | null): MarketRow[] {
  const count = (row: MarketRow) => marketNumber(row, "posting_count", true);
  const pooled = rows.filter((row) => row.values._pooled === true);
  const named = rows.filter((row) => row.values._pooled !== true);
  const hasSector = (row: MarketRow) => !isRemainder(String(row.values.priority_sector ?? ""));
  const unsorted = named.filter((row) => !hasSector(row));
  const ranked = named
    .filter(hasSector)
    .sort((a, b) => (count(b) ?? -1) - (count(a) ?? -1))
    .slice(0, DIGEST_SECTORS);
  if (unsorted.length > 0) {
    const complete = unsorted.every((row) => count(row) !== null);
    const share = unsorted.reduce(
      (sum, row) => sum + (marketNumber(row, "market_momentum_score") ?? 0),
      0,
    );
    ranked.push({
      key: "no-sector",
      withheld: false,
      values: {
        _no_sector: true,
        posting_count: complete ? unsorted.reduce((sum, row) => sum + count(row)!, 0) : null,
        market_momentum_score: complete ? Math.round(share * 100) / 100 : null,
        _withheld_fields: complete ? [] : ["posting_count", "market_momentum_score"],
      },
    });
  }
  return [...ranked, ...pooled].map((row) => ({
    ...row,
    values: { ...row.values, suggested_action: digestAction(row, count(row), confidence) },
  }));
}

function digestAction(row: MarketRow, count: number | null, confidence: number | null): string {
  if (row.values._no_sector) return "notRanked";
  if (row.values._pooled === true || count === null) return "unavailable";
  if (count === 0) return "hold";
  if (confidence !== null && confidence < 0.5) return "validateSources";
  return count >= 25 ? "prioritize" : count >= 10 ? "investigate" : "watch";
}

/** These sources have no sector producer. Refuse sector views rather than substituting country totals. */
export async function fetchBettyMarket(
  moduleId: MarketModule,
  scope: BettyScope,
): Promise<MarketData> {
  if (scope.sector !== "all") return emptyMarket();
  if (moduleId === "ddss-sea") {
    const snapshot = await readBettyDdssMarket();
    // The server projection is totals-only; keep the released-slice limit here too, so a
    // withheld slice (candidate pipeline counts) is dropped even if it is ever sent.
    const released = new Set(releasedSlices("agg_ddss_native", []));
    const rows: BettyRow[] = snapshot.rows
      .filter((row) => released.has(row.slice_key))
      .map((row) => ({
        ...row,
        payload: JSON.stringify(row.payload),
      }));
    return buildScopedMarketData(rows, scope.country, moduleId);
  }
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows("agg_market_native", {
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
      filters: [{ column: "sector_scope", op: "eq", value: "all" }],
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) return buildScopedMarketData(rows, scope.country, moduleId);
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
  const data = buildMarketData(rows, country);
  if (moduleId === "ddss-sea") return data;
  const reviews = REVIEW_COUNTRIES.map((code) => ({ code, data: buildMarketData(rows, code) }));
  const fromEach = (slice: string) =>
    reviews.flatMap(({ code, data: own }) =>
      (own.slices[slice] ?? []).map((row) => ({
        ...row,
        key: `${code}-${row.key}`,
        values: { ...row.values, country_code: code },
      })),
    );
  data.slices.glassdoorCountries = fromEach("glassdoorSegments");
  data.slices.glassdoorComparisonQuarters = fromEach("glassdoorQuarters");
  data.slices.glassdoorGlobalBenchmark = (data.slices.glassdoorGlobalBenchmark ?? [])
    .filter((row) => {
      const count = marketNumber(row, "review_count", true);
      const minimum = marketNumber(row, "min_reviews");
      return count !== null && minimum !== null && count >= minimum;
    })
    .sort((a, b) => Number(b.values.review_count) - Number(a.values.review_count))
    .slice(0, 12)
    .map((row) => ({ ...row, values: { ...row.values, overall_count: row.values.review_count } }));
  return data;
}

export function marketWithheld(row: MarketRow, field: string): boolean {
  const fields = row.values._withheld_fields;
  return Array.isArray(fields) ? fields.includes(field) : row.withheld;
}

export function marketNumber(row: MarketRow, field: string, count = false): number | null {
  if (marketWithheld(row, field)) return null;
  const raw = row.values[field];
  if (raw == null || raw === "" || typeof raw === "boolean") return null;
  const value = Number(raw);
  return Number.isFinite(value) && (!count || value === 0 || value >= 5) ? value : null;
}
