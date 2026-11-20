import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
import { landscapeCount, landscapePoint, type LandscapePoint } from "./landscape";
import type { BettyScope } from "./scope";

/**
 * The three live M2 mix rollups (source: fetchLandscapeModule /
 * m2-source-payload-rollups.ts). They are country-scoped — the composition
 * aggregate already embeds them per sector — so they are read only for
 * sector "all" and used as a cross-check on the composition rows, never as
 * a substitute for a sector scope.
 */
export const LANDSCAPE_MIX_ROLLUPS = {
  serviceLine: {
    name: "dashboard_service_line_mix_rollup",
    columns: ["country_code", "service_line", "headcount", "share", "rank_order", "refreshed_at"],
  },
  workerType: {
    name: "dashboard_worker_type_rollup",
    columns: ["country_code", "worker_type", "headcount", "rent_signal_count"],
  },
  industryClusters: {
    name: "dashboard_industry_cluster_rollup",
    columns: ["country_code", "leadership_cluster", "headcount", "rank_order"],
  },
} as const;
export type LandscapeMixRollupKey = keyof typeof LANDSCAPE_MIX_ROLLUPS;
export type LandscapeMixRows = Record<LandscapeMixRollupKey, BettyRow[]>;

export function emptyLandscapeMixRows(): LandscapeMixRows {
  return { serviceLine: [], workerType: [], industryClusters: [] };
}

/** A complete rollup read within Tables' paging bound; never chart a truncated slice. */
async function readMixRollup(
  sourceName: string,
  columns: string[],
  country: string,
): Promise<BettyRow[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows(sourceName, {
      columns,
      filters: [{ column: "country_code", op: "eq", value: country }],
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) return rows;
  }
  // i18n-exempt: diagnostic exception, displayed through the translated load error.
  throw new BettyTableError(`Landscape rollup exceeds Tables paging bound: ${sourceName}`);
}

/**
 * Live mix rollups for a country scope. A rollup that has not been imported
 * yet reads as empty — the composition rows stay the source of truth — while
 * any other read failure still throws.
 */
export async function fetchLandscapeMixRollups(scope: BettyScope): Promise<LandscapeMixRows> {
  if (scope.sector !== "all") return emptyLandscapeMixRows();
  const rows = emptyLandscapeMixRows();
  await Promise.all(
    (Object.keys(LANDSCAPE_MIX_ROLLUPS) as LandscapeMixRollupKey[]).map(async (key) => {
      const table = LANDSCAPE_MIX_ROLLUPS[key];
      try {
        rows[key] = await readMixRollup(table.name, [...table.columns], scope.country);
      } catch (error) {
        if (
          error instanceof BettyTableError &&
          /is not in AgenticOS Tables|has no column/.test(error.message)
        ) {
          rows[key] = [];
          return;
        }
        throw error;
      }
    }),
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Point builders (pure). Shares require a complete, visible denominator:
// suppressed buckets never become zero, and a share is never reconstructed.
// ---------------------------------------------------------------------------

export type LandscapeMixPoints = {
  serviceLine: LandscapePoint[];
  workerType: LandscapePoint[];
  industryClusters: LandscapePoint[];
};

/** The workforce rollup's leadership-cluster codes, named as the sector picker names them. */
const CLUSTER_SECTOR: Record<string, "hps" | "mnc" | "big"> = {
  HMPS: "hps",
  HPS: "hps",
  MNC: "mnc",
  BIG: "big",
};

/** "HMPS - Public Service Aligned" reads "Health & Public Service · Public Service Aligned". */
export function industryClusterLabel(label: string, sectorLabels: Record<string, string>): string {
  const [rawCode, ...rest] = label.split(" - ");
  const code = (rawCode ?? "").trim();
  const sector = CLUSTER_SECTOR[code.toUpperCase()];
  const name = sector ? (sectorLabels[sector] ?? code) : code;
  return rest.length ? `${name} · ${rest.join(" - ").trim()}` : name;
}

function byRank(a: BettyRow, b: BettyRow): number {
  const rankA = Number(a.rank_order ?? Number.MAX_SAFE_INTEGER);
  const rankB = Number(b.rank_order ?? Number.MAX_SAFE_INTEGER);
  if (Number.isFinite(rankA) && Number.isFinite(rankB) && rankA !== rankB) return rankA - rankB;
  return Number(b.headcount ?? -1) - Number(a.headcount ?? -1);
}

export function buildLandscapeMixPoints(
  rows: LandscapeMixRows,
  sectorLabels: Record<string, string>,
): LandscapeMixPoints {
  return {
    serviceLine: [...rows.serviceLine]
      .sort(byRank)
      .map((row) => landscapePoint(String(row.service_line ?? ""), row.headcount, row.share)),
    workerType: [...rows.workerType]
      .sort((a, b) => String(a.worker_type ?? "").localeCompare(String(b.worker_type ?? "")))
      .map((row) => landscapePoint(String(row.worker_type ?? ""), row.headcount)),
    industryClusters: [...rows.industryClusters]
      .sort(byRank)
      .map((row) =>
        landscapePoint(
          industryClusterLabel(String(row.leadership_cluster ?? ""), sectorLabels),
          row.headcount,
        ),
      ),
  };
}

/** Counts under 5 are suppressed in the rollup itself; this only guards the read path. */
export function mixRollupCount(value: unknown): number | null {
  return landscapeCount(value);
}
