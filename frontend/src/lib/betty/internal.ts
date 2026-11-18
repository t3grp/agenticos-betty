import {
  countCell,
  countTable,
  dateCell,
  familyGroups,
  isMissingBettyTable,
  publishedCount,
  readNativeAggregate,
  textValue,
  type AggregateCell,
  type AggregateRow,
  type AggregateTable,
  type PanelReason,
  type PanelStatus,
} from "./native-aggregate";

export type InternalPanel = { id: string; status: PanelStatus; reason: PanelReason | null };

/**
 * Every panel of betty-next's Source Controls page (`/internal`, fed by `fetchInternalContext`
 * at a62994725), in the order the Batch 2 contract lists them. Row-level panels are `gated`
 * on #100, as the M16 panels are, and their counts appear as aggregates beside them.
 */
export const INTERNAL_PANELS: readonly InternalPanel[] = [
  { id: "answers.questions", status: "gap", reason: "narrative" },
  { id: "cards.summary", status: "partial", reason: "rowText" },
  { id: "cards.rows", status: "gated", reason: "gated" },
  { id: "evidence.links", status: "gated", reason: "gated" },
  { id: "evidence.coverage", status: "ported", reason: null },
  { id: "evidence.validation", status: "ported", reason: null },
  { id: "evidence.type", status: "ported", reason: null },
  { id: "evidence.source", status: "ported", reason: null },
  { id: "requirements.skills", status: "gated", reason: "gated" },
  { id: "requirements.priority", status: "ported", reason: null },
  { id: "requirements.horizon", status: "ported", reason: null },
  { id: "quality.byFamily", status: "partial", reason: "suppression" },
  { id: "freshness.byFamily", status: "ported", reason: null },
  { id: "pending.notOnPage", status: "gap", reason: "producer" },
];

export const INTERNAL_TABLE_IDS = [
  "cards.summary",
  "evidence.coverage",
  "evidence.validation",
  "evidence.type",
  "evidence.source",
  "requirements.priority",
  "requirements.horizon",
  "quality.byFamily",
  "freshness.byFamily",
] as const;
export type InternalTableId = (typeof INTERNAL_TABLE_IDS)[number];

/** Panels whose rows are all-country figures, not SG figures. */
export const INTERNAL_ALL_COUNTRY_PANELS: readonly InternalTableId[] = ["quality.byFamily"];

export function isInternalTableId(id: string): id is InternalTableId {
  return (INTERNAL_TABLE_IDS as readonly string[]).includes(id);
}

export type InternalData = { tables: Record<InternalTableId, AggregateTable> };

/**
 * The page's country scope. `agg_internal_native` holds SG rows only: an SEA scope beside SG
 * would let SG minus SEA give back a small count. SEA-scope cards and requirements are counted
 * inside SG, as betty-next's Source Controls reads them.
 */
export const INTERNAL_COUNTRY = "SG";
const WITHHELD: AggregateCell = { kind: "withheld" };

function label(row: AggregateRow): string {
  return textValue(row, "label") ?? row.key;
}

function sliceRows(rows: readonly AggregateRow[], slice: string): AggregateRow[] {
  return rows.filter((row) => row.slice === slice);
}

function groupRows(rows: readonly AggregateRow[], slice: string, group: string): AggregateRow[] {
  return sliceRows(rows, slice).filter((row) => textValue(row, "group_key") === group);
}

/** Quality per source family. `warn` is the only status shown, for the same reason as Synthesis: `pass` would disclose zero. */
function qualityTable(rows: readonly AggregateRow[]): AggregateTable {
  return {
    columns: ["family", "sourceFiles", "rawRows", "findings", "critical", "status"],
    rows: familyGroups(rows).map(
      ({ family, metrics }): { label: string; cells: AggregateCell[] } => ({
        label: family,
        cells: [
          countCell(metrics.sourceFiles),
          countCell(metrics.rawRows),
          countCell(metrics.findings),
          countCell(metrics.critical),
          publishedCount(metrics.critical) === null ? WITHHELD : { kind: "key", key: "warn" },
        ],
      }),
    ),
  };
}

/** Latest snapshot and ingest dates per family, with the count of files that carry no snapshot date. */
function freshnessTable(rows: readonly AggregateRow[]): AggregateTable {
  return {
    columns: ["family", "latestSnapshot", "latestIngested", "withoutDate"],
    rows: familyGroups(rows).map(
      ({ family, metrics }): { label: string; cells: AggregateCell[] } => ({
        label: family,
        cells: [
          dateCell(textValue(metrics.latest, "latest_snapshot_date")),
          dateCell(textValue(metrics.latest, "latest_ingested_at")),
          countCell(metrics.withoutSnapshotDate),
        ],
      }),
    ),
  };
}

/** Builds the Source Controls view from the rows of `agg_internal_native`, for the SG scope. */
export function buildInternalData(rows: readonly AggregateRow[]): InternalData {
  const scoped = rows.filter((row) => row.country === INTERNAL_COUNTRY);
  return {
    tables: {
      "cards.summary": countTable(["measure", "cards"], sliceRows(scoped, "cards"), label),
      "evidence.coverage": countTable(["coverage", "cards"], sliceRows(scoped, "coverage"), label),
      "evidence.validation": countTable(
        ["validation", "links"],
        groupRows(scoped, "links", "validation"),
        label,
      ),
      "evidence.type": countTable(
        ["evidenceType", "links"],
        groupRows(scoped, "links", "evidence"),
        label,
      ),
      "evidence.source": countTable(
        ["source", "links"],
        groupRows(scoped, "links", "source"),
        label,
      ),
      "requirements.priority": countTable(
        ["priority", "requirements"],
        groupRows(scoped, "requirements", "priority"),
        label,
      ),
      "requirements.horizon": countTable(
        ["horizon", "requirements"],
        groupRows(scoped, "requirements", "horizon"),
        label,
      ),
      "quality.byFamily": qualityTable(sliceRows(scoped, "quality")),
      "freshness.byFamily": freshnessTable(sliceRows(scoped, "freshness")),
    },
  };
}

/**
 * Reads the Source Controls rows for SG, the one scope the table holds.
 * Null means `agg_internal_native` is not imported yet, and the view shows its unavailable state.
 */
export async function fetchBettyInternal(): Promise<InternalData | null> {
  try {
    return buildInternalData(await readNativeAggregate("agg_internal_native", INTERNAL_COUNTRY));
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    throw error;
  }
}
