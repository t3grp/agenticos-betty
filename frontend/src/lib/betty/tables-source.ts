/**
 * Betty's dashboard data, read from AgenticOS Tables (the read side of
 * scripts/betty/import_dashboard_tables.py and betty-docs/betty/dashboard-tables.md).
 *
 * Every source table is a Tables table named "Betty · <source table>". Columns
 * are matched by label, which is the source column name. Reads go through
 * lib/tables-api.ts, the one client for the Tables routes.
 *
 * Limits of the Tables query API, which shape what can be read here:
 * - a page is at most 100 records and `skip` stops at 10,000, so these reads
 *   ask for a bounded page (never "all rows");
 * - sort is by created_at, updated_at or a column id only, so ties come back in
 *   record-id order, not a secondary sort.
 */

import { getTable, listTables, queryRecords } from "@/lib/tables-api";
import type { CellValue, ColumnDef, FilterOp, RecordQuery, TableRead } from "@/types/tables";

import { releasedSlices } from "./people-disclosure";
import type { BettyScope } from "./scope";
import type { BettyBootstrapResponse, BettyInsight, BettyScopeCountry } from "./types";
import {
  landscapeCount,
  landscapePoint,
  attachLandscapeNative,
  buildLandscapeData,
  latestLandscapeSnapshot,
  LANDSCAPE_NATIVE_TABLES,
  type LandscapeData,
  type LandscapeNativeRows,
} from "./landscape";

// i18n-exempt: the table-name prefix is a data key in AgenticOS Tables, not UI copy.
export const BETTY_TABLE_PREFIX = "Betty · ";

export class BettyTableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BettyTableError";
  }
}

export type BettyRow = Record<string, CellValue>;

type RowFilter = { column: string; op: FilterOp; value?: CellValue | string[] };

const resolvedTables = new Map<string, Promise<TableRead>>();

/**
 * The live "Betty · <name>" table, with its columns. A failed lookup is not cached,
 * so a later read retries it.
 */
export function resolveBettyTable(sourceName: string): Promise<TableRead> {
  const cached = resolvedTables.get(sourceName);
  if (cached) return cached;
  const lookup = loadBettyTable(sourceName);
  resolvedTables.set(sourceName, lookup);
  lookup.catch(() => resolvedTables.delete(sourceName));
  return lookup;
}

async function loadBettyTable(sourceName: string): Promise<TableRead> {
  const name = `${BETTY_TABLE_PREFIX}${sourceName}`;
  const page = await listTables({ search: name, limit: 100 });
  const match = page.items.find((item) => item.name === name && !item.archived_at);
  if (!match) {
    // i18n-exempt: a diagnostic thrown to the caller, never rendered.
    throw new BettyTableError(`"${name}" is not in AgenticOS Tables`);
  }
  return getTable(match.id);
}

function columnFor(table: TableRead, label: string): ColumnDef {
  const column = table.columns.find((item) => item.label === label);
  if (!column) {
    // i18n-exempt: a diagnostic thrown to the caller, never rendered.
    throw new BettyTableError(`"${table.name}" has no column "${label}"`);
  }
  return column;
}

/**
 * Records of one Betty table as rows keyed by column label. Asks for at most 100
 * records. `columns` limits the cells returned to those labels. A withheld people table or
 * column is refused before any request, and a mixed table is asked for its released slices only.
 */
export async function readBettyRows(
  sourceName: string,
  options: {
    columns: string[];
    filters?: RowFilter[];
    sort?: { column: string; direction: "asc" | "desc" };
    limit: number;
    skip?: number;
  },
): Promise<BettyRow[]> {
  const slices = releasedSlices(sourceName, options.columns);
  const filters: RowFilter[] = [
    ...(options.filters ?? []),
    ...(slices ? [{ column: "slice_key", op: "in" as const, value: [...slices] }] : []),
  ];
  const table = await resolveBettyTable(sourceName);
  const query: RecordQuery = {
    columns: options.columns.map((label) => columnFor(table, label).id),
    filters: filters.map((filter) => ({
      column_id: columnFor(table, filter.column).id,
      op: filter.op,
      value: filter.value,
    })),
    sort: options.sort
      ? { by: columnFor(table, options.sort.column).id, direction: options.sort.direction }
      : { by: "created_at", direction: "asc" },
    skip: options.skip ?? 0,
    limit: options.limit,
  };
  const page = await queryRecords(table.id, query);
  return page.items.map((record) => {
    const row: BettyRow = {};
    for (const label of options.columns) {
      row[label] = record.values[columnFor(table, label).id] ?? null;
    }
    return row;
  });
}

/** Read a complete aggregate slice within Tables' paging bound; never chart a truncated slice. */
async function landscapeRows(
  sourceName: string,
  columns: string[],
  filters: RowFilter[],
): Promise<BettyRow[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows(sourceName, { columns, filters, limit: 100, skip });
    rows.push(...page);
    if (page.length < 100) return rows;
  }
  // i18n-exempt: diagnostic, never displayed as UI copy.
  throw new BettyTableError(`Aggregate slice exceeds Tables paging bound: ${sourceName}`);
}

async function landscapeDiagnostics(country: string): Promise<unknown> {
  const [diagnostics, sources] = await Promise.all([
    landscapeRows("headcount_workbook_diagnostics", ["source_file_id", "scope", "payload"], []),
    landscapeRows(
      "source_files",
      ["source_file_id", "source_family", "snapshot_date", "ingested_at"],
      [{ column: "source_family", op: "eq", value: "employee_headcount" }],
    ),
  ]);
  const available = new Set(diagnostics.map((row) => text(row.source_file_id)));
  const latest = sources
    .filter((row) => available.has(text(row.source_file_id)))
    .sort(
      (a, b) =>
        text(b.snapshot_date).localeCompare(text(a.snapshot_date)) ||
        text(b.ingested_at).localeCompare(text(a.ingested_at)),
    )[0];
  const selected = diagnostics.find(
    (row) => row.source_file_id === latest?.source_file_id && row.scope === country,
  );
  if (!selected?.payload) return null;
  const parsed: unknown =
    typeof selected.payload === "string" ? JSON.parse(selected.payload) : selected.payload;
  return parsed;
}

/** Optional imported rollups may be absent until their first import. Other read failures remain errors. */
async function optionalLandscapeRows(
  name: string,
  columns: string[],
  filters: RowFilter[],
): Promise<BettyRow[]> {
  try {
    return await landscapeRows(name, columns, filters);
  } catch (error) {
    if (
      error instanceof BettyTableError &&
      /is not in AgenticOS Tables|has no column/.test(error.message)
    )
      return [];
    throw error;
  }
}

function sourceNumber(value: CellValue | undefined): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Country-only workbook and canonical-role supplements retain their source population and freshness. */
async function attachLandscapeSupplements(
  data: LandscapeData,
  country: string,
): Promise<LandscapeData> {
  const [sources, atp, comparison, derived] = await Promise.all([
    optionalLandscapeRows(
      "source_files",
      [
        "source_file_id",
        "source_family",
        "snapshot_date",
        "ingested_at",
        "file_sha256",
        "raw_row_count",
      ],
      [],
    ),
    optionalLandscapeRows(
      "atp_hc_fact",
      [
        "country",
        "source_file_id",
        "org_unit_3",
        "metric_name",
        "management_level",
        "fy25",
        "fy26",
        "fy27",
      ],
      [{ column: "country", op: "eq", value: country }],
    ),
    optionalLandscapeRows(
      "dashboard_role_family_comparison_rollup",
      [
        "country_code",
        "canonical_role_family_key",
        "canonical_role_family_name",
        "internal_supply",
        "external_demand",
      ],
      [{ column: "country_code", op: "eq", value: country }],
    ),
    optionalLandscapeRows(
      "dashboard_headcount_derived_insight_rollup",
      [
        "country_key",
        "source_file_id",
        "section",
        "label",
        "count",
        "value",
        "percent",
        "sort_order",
        "row_order",
      ],
      [{ column: "country_key", op: "eq", value: country }],
    ),
  ]);
  const latestAtp = sources
    .filter(
      (row) =>
        row.source_family === "atp_hc_fact" &&
        /^[a-f0-9]{64}$/i.test(text(row.file_sha256)) &&
        atp.some((fact) => fact.source_file_id === row.source_file_id),
    )
    .sort((a, b) => text(b.ingested_at).localeCompare(text(a.ingested_at)))[0];
  const levels = new Map<
    string,
    { fy25: number | null; fy26: number | null; fy27: number | null }
  >();
  for (const row of atp) {
    if (
      row.source_file_id !== latestAtp?.source_file_id ||
      !text(row.org_unit_3) ||
      row.org_unit_3 === "Total" ||
      // i18n-exempt: exact imported ATP metric key.
      row.metric_name !== "Ending FTE" ||
      !/^\d+$/.test(text(row.management_level))
    )
      continue;
    const label = text(row.management_level);
    const level = levels.get(label) ?? { fy25: null, fy26: null, fy27: null };
    for (const year of ["fy25", "fy26", "fy27"] as const) {
      const value = sourceNumber(row[year]);
      if (value !== null) level[year] = (level[year] ?? 0) + value;
    }
    levels.set(label, level);
  }
  data.atp = [...levels]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([label, values]) => ({
      label,
      fy25: landscapeCount(values.fy25),
      fy26: landscapeCount(values.fy26),
      fy27: landscapeCount(values.fy27),
    }));
  // Every family with internal headcount, whatever its market demand. The mapped count is
  // compared with the snapshot count, so it covers that whole population, not the ranked rows.
  const mappedSupply = new Map<string, number>();
  const families = new Map<string, { label: string; supply: number; demand: number }>();
  for (const row of comparison) {
    const key = text(row.canonical_role_family_key);
    const supply = sourceNumber(row.internal_supply);
    const demand = sourceNumber(row.external_demand);
    if (!key || key === "OTHER_UNCLASSIFIED" || supply === null) continue;
    mappedSupply.set(key, (mappedSupply.get(key) ?? 0) + supply);
    if (demand === null) continue;
    const family = families.get(key) ?? {
      label: text(row.canonical_role_family_name),
      supply: 0,
      demand: 0,
    };
    family.supply += supply;
    family.demand += demand;
    families.set(key, family);
  }
  data.mappedRoleFamilies =
    [...mappedSupply.values()].filter((total) => landscapeCount(total) !== null).length || null;
  data.comparison = [...families]
    .sort(
      ([aKey, a], [bKey, b]) =>
        b.demand - a.demand || b.supply - a.supply || aKey.localeCompare(bKey),
    )
    .slice(0, 8)
    .filter(([, row]) => landscapeCount(row.supply) !== null && landscapeCount(row.demand) !== null)
    .map(([, row]) => row);
  // raw_row_count is the imported evidence that this source workbook has loaded rows.
  const latestHeadcount = sources
    .filter(
      (row) =>
        row.source_family === "employee_headcount" && (sourceNumber(row.raw_row_count) ?? 0) > 0,
    )
    .sort(
      (a, b) =>
        text(b.snapshot_date).localeCompare(text(a.snapshot_date)) ||
        text(b.ingested_at).localeCompare(text(a.ingested_at)),
    )[0];
  const current = derived
    .filter((row) => row.source_file_id === latestHeadcount?.source_file_id)
    .sort((a, b) => Number(a.row_order) - Number(b.row_order));
  const total = sourceNumber(
    // i18n-exempt: exact imported summary-row label.
    current.find((row) => row.section === "summary_signal" && row.label === "Report headcount")
      ?.count,
  );
  if (latestHeadcount) {
    data.panels.lifecycle = [];
    data.panels.timeAtLevel = [];
  }
  for (const [section, panel] of [
    ["lifecycle_signal", "lifecycle"],
    ["progression_pressure", "timeAtLevel"],
  ] as const) {
    const rows = current.filter((row) => row.section === section);
    if (!rows.length) continue;
    const hiddenBand =
      section === "progression_pressure" && rows.some((row) => landscapeCount(row.count) === null);
    data.panels[panel] = rows.map((row) => {
      const count = sourceNumber(row.count);
      const complementHidden =
        total !== null && count !== null && total - count > 0 && total - count < 5;
      return landscapePoint(
        text(row.label),
        hiddenBand || complementHidden ? null : count,
        hiddenBand || complementHidden || total === null ? null : row.percent,
      );
    });
  }
  return data;
}

/** Landscape uses country/sector aggregates, with country-only diagnostic panels in all-sector scope. */
export async function fetchBettyLandscapeFromTables(scope: BettyScope): Promise<LandscapeData> {
  const country: RowFilter[] = [{ column: "country_code", op: "eq", value: scope.country }];
  const scoped: RowFilter[] = [...country, { column: "sector", op: "eq", value: scope.sector }];
  const [composition, metrics, structure, diagnostics, demographics, matrix] = await Promise.all([
    landscapeRows(
      "agg_landscape_composition",
      [
        "country_code",
        "sector",
        "service_rows",
        "worker_type_rows",
        "industry_cluster_rows",
        "role_family_rows",
        "job_family_group_rows",
      ],
      scoped,
    ),
    landscapeRows(
      "agg_dashboard_metrics_by_sector",
      ["country_code", "sector", "table_name", "count"],
      scoped,
    ),
    landscapeRows(
      "agg_job_family_structure",
      ["country_code", "sector", "group_to_family", "family_to_profile", "total", "partial"],
      scoped,
    ),
    landscapeDiagnostics(scope.country),
    scope.sector === "all"
      ? landscapeRows(
          "dashboard_demographic_mix_rollup",
          ["country_code", "mix_type", "label", "count", "percent", "sort_order"],
          country,
        )
      : Promise.resolve([]),
    scope.sector === "all"
      ? landscapeRows(
          "dashboard_industry_heatmap_count_rollup",
          ["country_code", "level_label", "industry", "count"],
          country,
        )
      : Promise.resolve([]),
  ]);
  if (composition.length > 1 || structure.length > 1) {
    // i18n-exempt: diagnostic, never displayed as UI copy.
    throw new BettyTableError("Landscape has duplicate scope aggregates");
  }
  const data = buildLandscapeData({
    composition: composition[0] ?? {},
    metrics,
    structure: structure[0] ?? {},
    diagnostics,
    demographics: demographics.sort((a, b) => Number(a.sort_order) - Number(b.sort_order)),
    matrix,
  });
  const native = {} as LandscapeNativeRows;
  // Singapore stays with the native tables even when they hold nothing: an empty snapshot is withheld.
  // So does a picked cluster, because the country's mixes are not the cluster's.
  let ownsDemographics = scope.country === "SG" || scope.sector !== "all";
  await Promise.all(
    (Object.keys(LANDSCAPE_NATIVE_TABLES) as (keyof LandscapeNativeRows)[]).map(async (key) => {
      if (key === "mdRatio" && scope.sector !== "all") {
        native[key] = [];
        return;
      }
      const table = LANDSCAPE_NATIVE_TABLES[key];
      const sector = key === "contractor" || key === "content" ? "all" : scope.sector;
      const rows = await landscapeRows(
        table.name,
        [...table.columns, "snapshot_at", "scope_marker"],
        [
          { column: "country_code", op: "eq", value: scope.country },
          { column: "sector_scope", op: "eq", value: sector },
        ],
      );
      if (key === "career" && rows.length > 0) ownsDemographics = true;
      native[key] = latestLandscapeSnapshot(rows);
    }),
  );
  const complete = attachLandscapeNative(data, native, ownsDemographics);
  return scope.sector === "all" ? attachLandscapeSupplements(complete, scope.country) : complete;
}

function text(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  return Array.isArray(value) ? JSON.stringify(value) : String(value);
}

function integer(value: CellValue | undefined): number {
  return Number(value ?? 0);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

/** Scope headcounts for every country, from dashboard_workforce_scope_rollup. */
export async function fetchScopeCountries(): Promise<{
  countries: BettyScopeCountry[];
  refreshedAt: string | null;
}> {
  const rows = await readBettyRows("dashboard_workforce_scope_rollup", {
    columns: [
      "country_code",
      "country",
      "default_scope_mode",
      "scope_basis",
      "source_headcount",
      "scoped_headcount",
      "excluded_headcount",
      "refreshed_at",
    ],
    limit: 100,
  });
  const countries = rows
    .map((row) => ({
      countryCode: text(row.country_code),
      country: text(row.country),
      mode: text(row.default_scope_mode),
      defaultScope: text(row.scope_basis),
      sourceHeadcount: integer(row.source_headcount),
      scopedHeadcount: integer(row.scoped_headcount),
      excludedHeadcount: integer(row.excluded_headcount),
      explanation: text(row.scope_basis),
    }))
    .sort((a, b) => a.countryCode.localeCompare(b.countryCode));
  const refreshed = rows
    .map((row) => text(row.refreshed_at))
    .filter((value) => value !== "")
    .sort()
    .at(-1);
  return { countries, refreshedAt: refreshed ?? null };
}

/**
 * The insights shown on the Executive page: the stream's cards for this country
 * and the SEA-wide ones, highest severity first, ties broken by headline, at most
 * 8 (as betty-next's bootstrap takes them). Tables sorts by one column only, so
 * this reads up to 100 cards (the page limit) and orders them here.
 */
async function loadInsightCards(scope: BettyScope): Promise<BettyInsight[]> {
  const rows = await readBettyRows("insight_card_stream", {
    columns: [
      "headline",
      "evidence_summary",
      "recommended_action",
      "confidence_label",
      "validation_status",
      "rbac_scope",
      "why_paths",
      "severity_score",
    ],
    filters: [{ column: "country_scope", op: "in", value: [scope.country, "SEA"] }],
    sort: { column: "severity_score", direction: "desc" },
    limit: 100,
  });
  const ordered = [...rows].sort(
    (a, b) =>
      integer(b.severity_score) - integer(a.severity_score) ||
      text(a.headline).localeCompare(text(b.headline)),
  );
  return ordered.map((row) => {
    const evidence = text(row.evidence_summary);
    const recommendation = text(row.recommended_action);
    return {
      headline: text(row.headline),
      evidence,
      evidenceSummary: evidence,
      recommendation,
      recommendedAction: recommendation,
      confidence: capitalize(text(row.confidence_label)),
      reviewState: text(row.validation_status),
      rbacScope: text(row.rbac_scope),
      provenance: text(row.why_paths),
    };
  });
}

export async function fetchInsightCards(scope: BettyScope): Promise<BettyInsight[]> {
  return (await loadInsightCards(scope)).slice(0, 8);
}

/** The Executive bootstrap, built from Tables. */
export async function fetchBettyBootstrapFromTables(
  scope: BettyScope,
): Promise<BettyBootstrapResponse> {
  const [{ countries, refreshedAt }, allInsights] = await Promise.all([
    fetchScopeCountries(),
    loadInsightCards(scope),
  ]);
  const insights = allInsights.slice(0, 8);
  const selected = countries.find((entry) => entry.countryCode === scope.country);
  return {
    module: "bootstrap",
    data: {
      // i18n-exempt: a product name, not translated.
      dataSource: { type: "live", label: "AgenticOS Tables" },
      scope: {
        countries,
        defaultCountry: scope.country,
        filterModel: {
          country: selected?.defaultScope ?? "",
          industryCluster: "",
          workerType: "",
        },
      },
      filters: {
        country: countries.map((entry) => entry.countryCode),
        industryCluster: [],
        workerType: [],
      },
      insights,
      pendingReviewCount: allInsights.filter((item) => {
        const state = String(item.reviewState || "").toLowerCase();
        return !(state.includes("approved") || state.includes("validated"));
      }).length,
    },
    meta: {
      country: scope.country,
      generatedAt: refreshedAt ?? new Date().toISOString(),
      source: "live",
    },
  };
}
