import { latestLandscapeSnapshot } from "./landscape";
import { buildMarketData, marketNumber, type MarketRow } from "./market";
import { privateEstimates } from "./planning";
import type { BettyScope } from "./scope";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

/**
 * Native ports of betty-next's `into-the-future` (m13) and `action` (m8) modules.
 * Aggregate views only: row-level panels are gated until #100, and panels without an
 * imported aggregate producer say so. See docs/pr-automation/into-the-future-action-mapping.md.
 */
export type FutureActionModule = "into-the-future" | "action";
export type ActionSlice = "watchlist" | "interventions" | "pyramid";
export type PanelStatus = "aggregate" | "gated" | "producer";
export type FutureActionPanel = {
  id: string;
  tab: string;
  status: PanelStatus;
  slice?: ActionSlice;
  /** Panel carries betty-next description copy under `betty.futureAction.panels.<id>.description`. */
  description?: boolean;
};
export type ActionData = {
  /** False when the SG-only aggregates do not cover this scope; the pyramid can still have rows. */
  available: boolean;
  slices: Record<ActionSlice, MarketRow[]>;
};

export const FUTURE_ACTION_TABS: Record<FutureActionModule, readonly string[]> = {
  "into-the-future": ["country", "rp", "cluster", "account", "navigate"],
  action: ["readiness", "watchlist", "owners", "interventions", "future"],
};

export const FUTURE_ACTION_PANELS: Record<FutureActionModule, FutureActionPanel[]> = {
  "into-the-future": [
    { id: "marketMatrix", tab: "country", status: "producer", description: true },
    { id: "rpMatrix", tab: "rp", status: "producer", description: true },
    { id: "clusterMatrix", tab: "cluster", status: "producer", description: true },
    { id: "accounts", tab: "account", status: "gated", description: true },
    { id: "navigate", tab: "navigate", status: "gated", description: true },
  ],
  action: [
    { id: "allocation", tab: "readiness", status: "producer", description: true },
    { id: "readinessScore", tab: "readiness", status: "producer", description: true },
    { id: "watchlist", tab: "watchlist", status: "aggregate", slice: "watchlist" },
    { id: "watchlistRoles", tab: "watchlist", status: "gated" },
    { id: "ownerMatrix", tab: "owners", status: "gated" },
    { id: "namedOwners", tab: "owners", status: "producer", description: true },
    {
      id: "interventions",
      tab: "interventions",
      status: "aggregate",
      slice: "interventions",
      description: true,
    },
    {
      id: "futurePyramid",
      tab: "future",
      status: "aggregate",
      slice: "pyramid",
      description: true,
    },
  ],
};

// i18n-exempt: Aggregate bucket data key written by the producers; the visible label uses the catalog.
const POOLED_LABEL = "Other (<5 each)";

export const emptyAction = (available = false): ActionData => ({
  available,
  slices: { watchlist: [], interventions: [], pyramid: [] },
});

/** One packed slice of an SG aggregate (one record per view/slice; payload is a JSON array). */
export function packedSlice(
  rows: BettyRow[],
  viewId: string,
  sliceKey: string,
): Record<string, unknown>[] {
  const record = rows.find(
    (row) => row.view_id === viewId && row.slice_key === sliceKey && row.country_code === "SG",
  );
  if (!record) return [];
  const raw = typeof record.payload === "string" ? JSON.parse(record.payload) : record.payload;
  return Array.isArray(raw)
    ? raw.filter(
        (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
      )
    : [];
}

function countRow(label: string, count: unknown, extra: Record<string, unknown> = {}): MarketRow {
  const known = count !== null && count !== undefined && count !== "";
  return {
    key: label,
    withheld: !known,
    values: {
      label,
      count: known ? count : null,
      unit: "count",
      ...extra,
      _withheld_fields: known ? [] : ["count"],
    },
  };
}

/**
 * Small-cell policy on top of the producer's: counts under 5 pool into "Other (<5 each)"
 * (the #132 helper). A producer pool and a client pool merge; the sum shows only when both are known.
 * Every other field on a row whose count is hidden is hidden too.
 */
export function poolCounts(rows: MarketRow[], extraFields: readonly string[] = []): MarketRow[] {
  const sourcePool = rows.find((row) => row.values._pooled === true);
  const pooled = privateEstimates(rows.filter((row) => row !== sourcePool));
  const clientPool = pooled.find((row) => row.key === "__pooled__");
  let result = pooled;
  if (sourcePool && clientPool) {
    const a = marketNumber(sourcePool, "count", true);
    const b = marketNumber(clientPool, "count", true);
    const count = a !== null && b !== null ? a + b : null;
    result = [
      ...pooled.filter((row) => row !== clientPool),
      {
        key: "__pooled__",
        withheld: count === null,
        values: { ...clientPool.values, count, _withheld_fields: count === null ? ["count"] : [] },
      },
    ];
  } else if (sourcePool) {
    result = [...pooled, { ...sourcePool, key: "__pooled__" }];
  }
  return result.map((row) => {
    if (marketNumber(row, "count", true) !== null && row.key !== "__pooled__") return row;
    const values = { ...row.values };
    for (const field of extraFields) values[field] = null;
    return { ...row, values };
  });
}

export function buildWatchlist(items: Record<string, unknown>[]): MarketRow[] {
  return poolCounts(
    items.map((item) =>
      countRow(String(item.priority), item.roles, {
        aging: item.mean_aging_days ?? null,
        _pooled: item.priority === POOLED_LABEL,
      }),
    ),
    ["aging"],
  );
}

/** Career levels start with their number, so they sort by it and not as text. */
const levelNumber = (row: MarketRow) =>
  row.key === "__pooled__" ? Number.POSITIVE_INFINITY : parseFloat(String(row.values.label)) || 0;

export function buildInterventions(items: Record<string, unknown>[]): MarketRow[] {
  return poolCounts(
    items.map((item) =>
      countRow(String(item.management_level), item.learners, { hours: item.hours ?? null }),
    ),
    ["hours"],
  ).sort((a, b) => levelNumber(a) - levelNumber(b));
}

// i18n-exempt: Imported career level keys in career order, not UI copy.
const CAREER_ORDER = ["MD", "Senior Manager", "Manager", "Consultant", "Analyst", "Associate"];

/** Current workforce levels of a country without the SG career aggregate. */
export function buildCountryPyramid(rows: BettyRow[], country: string): MarketRow[] {
  const order = (row: MarketRow) => {
    const index = CAREER_ORDER.indexOf(String(row.values.label));
    return index < 0 ? CAREER_ORDER.length : index;
  };
  return poolCounts(
    (buildMarketData(rows, country).slices.currentPyramid ?? [])
      .map((row) =>
        countRow(String(row.values.label), row.withheld ? null : row.values.count, {
          _pooled: row.values._pooled === true,
        }),
      )
      .sort((a, b) => order(a) - order(b)),
  );
}

export function buildPyramid(rows: BettyRow[]): MarketRow[] {
  return poolCounts(
    latestLandscapeSnapshot(rows)
      .filter((row) => row.metric === "career")
      .sort((left, right) => Number(left.sort_order) - Number(right.sort_order))
      .map((row) =>
        countRow(String(row.label), row.withheld === true ? null : row.current_count, {
          _pooled: row.pooled === true,
        }),
      ),
  );
}

async function careerRows(): Promise<BettyRow[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip < 2000; skip += 100) {
    const page = await readBettyRows("agg_sg_landscape_career", {
      columns: [
        "country_code",
        "sector_scope",
        "metric",
        "label",
        "current_count",
        "sort_order",
        "pooled",
        "withheld",
        "snapshot_at",
        "scope_marker",
      ],
      filters: [
        { column: "country_code", op: "eq", value: "SG" },
        { column: "sector_scope", op: "eq", value: "all" },
        { column: "metric", op: "in", value: ["career", "__scope__"] },
      ],
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) return rows;
  }
  // i18n-exempt: Internal diagnostic rendered through the translated query error.
  throw new BettyTableError("Current career aggregate exceeds Tables paging bound");
}

function packedRead(sourceName: string, viewId: string, sliceKey: string) {
  return readBettyRows(sourceName, {
    columns: ["view_id", "slice_key", "country_code", "payload"],
    filters: [
      { column: "view_id", op: "eq", value: viewId },
      { column: "slice_key", op: "eq", value: sliceKey },
    ],
    limit: 100,
  });
}

function countryPyramidRows(country: string) {
  return readBettyRows("agg_planning_native", {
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
      { column: "country_code", op: "eq", value: country },
      { column: "sector_scope", op: "eq", value: "all" },
      { column: "slice_key", op: "in", value: ["__scope__", "currentPyramid"] },
    ],
    limit: 100,
  });
}

/**
 * Into-the-future has no imported aggregate producer, so it never reads. The action aggregates
 * exist for Singapore across all sectors only; other countries have the workforce shape alone.
 */
export async function fetchBettyFutureAction(
  moduleId: FutureActionModule,
  scope: BettyScope,
): Promise<ActionData> {
  if (moduleId !== "action" || scope.sector !== "all") return emptyAction();
  if (scope.country !== "SG") {
    const data = emptyAction();
    data.slices.pyramid = buildCountryPyramid(
      await countryPyramidRows(scope.country),
      scope.country,
    );
    return data;
  }
  const [watchlist, learning, career] = await Promise.all([
    packedRead("agg_sg_planning", "action_planning", "role_watchlist"),
    packedRead("agg_sg_skills_learning", "learning", "agg_interventions_learning_by_level"),
    careerRows(),
  ]);
  return {
    available: true,
    slices: {
      watchlist: buildWatchlist(packedSlice(watchlist, "action_planning", "role_watchlist")),
      interventions: buildInterventions(
        packedSlice(learning, "learning", "agg_interventions_learning_by_level"),
      ),
      pyramid: buildPyramid(career),
    },
  };
}

export function formatCount(row: MarketRow, field = "count"): string | null {
  const value = field === "count" ? marketNumber(row, "count", true) : marketNumber(row, field);
  return value === null
    ? null
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

/** The four skill lenses of the source future-skills dataset (lead | ap27 | pipe | soft). */
export const FUTURE_SKILLS_LENSES = ["lead", "ap27", "pipe", "soft"] as const;
export type FutureSkillsLens = (typeof FUTURE_SKILLS_LENSES)[number];

export type SeaGateStatus = {
  /** BettyOS has no per-user feature gate, so the source gate is not enforced. */
  enforced: boolean;
  feature: "dashboard-skills";
  country: "SEA";
  industry: "all";
};

/**
 * The source SEA gate: feature `dashboard-skills`, country `SEA`, industry
 * `all`. BettyOS gates the whole Betty section on `tables:view` and has no
 * per-user feature gate, so this reports unenforced — an owner decision, not
 * a rewire of auth. See betty-docs/port-notes-c.md.
 */
export function seaGateStatus(): SeaGateStatus {
  return { enforced: false, feature: "dashboard-skills", country: "SEA", industry: "all" };
}
