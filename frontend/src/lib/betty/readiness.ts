import { z } from "zod";

import { latestLandscapeSnapshot } from "./landscape";
import { BETTY_COUNTRIES, type BettyScope } from "./scope";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

export const READINESS_SLICES = [
  "dashboard_skills_readiness_rollup",
  "agg_career_level_readiness",
  "agg_skill_breadth",
  "agg_capability_adjacency",
  "agg_skills_at_risk",
  "dashboard_learning_capability_rollup",
  "agg_learning_completion_daily",
  "agg_learning_completion_coverage",
  "agg_evidence_source_mix",
] as const;
export type ReadinessSlice = (typeof READINESS_SLICES)[number];
export type ReadinessRow = { key: string; values: Record<string, unknown>; withheld: boolean };
export type ReadinessData = {
  slices: Record<ReadinessSlice, ReadinessRow[]>;
  snapshot: string | null;
  peers: Record<string, ReadinessRow[]>;
};
const payloadSchema = z.record(z.string(), z.unknown());

export function emptyReadiness(): ReadinessData {
  return {
    slices: {
      dashboard_skills_readiness_rollup: [],
      agg_career_level_readiness: [],
      agg_skill_breadth: [],
      agg_capability_adjacency: [],
      agg_skills_at_risk: [],
      dashboard_learning_capability_rollup: [],
      agg_learning_completion_daily: [],
      agg_learning_completion_coverage: [],
      agg_evidence_source_mix: [],
    },
    snapshot: null,
    peers: {},
  };
}

/** Authoritative snapshot markers remove records retained by a keyed import. */
export function buildReadinessData(rows: BettyRow[]): ReadinessData {
  const data = emptyReadiness();
  data.snapshot =
    rows
      .map((row) => String(row.snapshot_at ?? ""))
      .sort()
      .at(-1) || null;
  for (const row of latestLandscapeSnapshot(rows)) {
    const slice = READINESS_SLICES.find((key) => key === row.slice_key);
    // i18n-exempt: diagnostic exception, displayed through the translated load error.
    if (!slice) throw new BettyTableError("Unknown readiness slice");
    const payload = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
    data.slices[slice].push({
      key: String(row.row_key),
      values: payloadSchema.parse(payload),
      withheld: row.withheld === true,
    });
  }
  return data;
}

/** Sector sources do not exist for this module. Never substitute country totals. */
export async function fetchBettyReadiness(scope: BettyScope): Promise<ReadinessData> {
  if (scope.sector !== "all") return emptyReadiness();
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows("agg_readiness_native", {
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
    if (page.length < 100) return buildScopedReadinessData(rows, scope.country);
  }
  // i18n-exempt: diagnostic exception, displayed through the translated load error.
  throw new BettyTableError("Readiness aggregate exceeds Tables paging bound");
}

/** Null stays unknown; scores and percentages are not subject to count thresholds. */
export function readinessNumber(row: ReadinessRow, field: string): number | null {
  if (readinessWithheld(row, field)) return null;
  if (field === "gap_to_target") {
    const current = readinessNumber(row, "readiness_score");
    const target = readinessNumber(row, "target_readiness_score");
    return current === null || target === null ? null : Math.max(0, target - current);
  }
  const value = row.values[field];
  if (value == null || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function readinessWithheld(row: ReadinessRow, field: string): boolean {
  if (field === "gap_to_target")
    return (
      readinessWithheld(row, "readiness_score") || readinessWithheld(row, "target_readiness_score")
    );
  const fields = row.values._withheld_fields;
  return Array.isArray(fields) ? fields.includes(field) : row.withheld;
}

/** Snapshot versions belong to one country; never compare their markers globally. */
export function buildScopedReadinessData(rows: BettyRow[], country: string): ReadinessData {
  const scoped = Object.fromEntries(
    BETTY_COUNTRIES.map(({ code }) => [
      code,
      buildReadinessData(rows.filter((row) => row.country_code === code)),
    ]),
  );
  const data = scoped[country] ?? emptyReadiness();
  data.peers = Object.fromEntries(
    Object.entries(scoped).map(([code, peer]) => [
      code,
      peer.slices.dashboard_skills_readiness_rollup,
    ]),
  );
  return data;
}
