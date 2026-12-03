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
import { fetchInsightCards } from "./tables-source";
import type { BettyInsight } from "./types";

export type InternalPanel = { id: string; status: PanelStatus; reason: PanelReason | null };

/**
 * Every panel of betty-next's Source Controls page (`/internal`, fed by `fetchInternalContext`
 * at a62994725), in the order the Batch 2 contract lists them. Row-level panels are `gated`
 * on #100, as the M16 panels are, and their counts appear as aggregates beside them.
 */
export const INTERNAL_PANELS: readonly InternalPanel[] = [
  { id: "answers.questions", status: "partial", reason: "substitution" },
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

/** One of the source's four agent questions (`dashboard-builders.ts` `buildAgentQuestions`). */
export type InternalAgentQuestion = { question: string; answer: string; source: string };

/**
 * The provenance summary behind the freshness table: how many source families
 * the aggregate covers, the latest snapshot and ingest dates across them, and
 * the total files without a snapshot date — null when any family's count is
 * withheld, so the total never discloses a small count.
 */
export type InternalProvenance = {
  families: number;
  latestSnapshot: string | null;
  latestIngested: string | null;
  filesWithoutDate: number | null;
};

export type InternalData = {
  tables: Record<InternalTableId, AggregateTable>;
  questions: InternalAgentQuestion[];
  provenance: InternalProvenance;
};

/**
 * The page's country scope. `agg_internal_native` holds SG rows only: an SEA scope beside SG
 * would let SG minus SEA give back a small count. SG counts SG-scope cards and requirements only;
 * SEA-wide ones stay out of the view.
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

/**
 * The source's four agent questions, from the top insight card of the stream.
 * The third question names an emerging skill in the source; the aggregate's
 * requirements slice carries priority and horizon counts only, no skill names,
 * so it always carries the source's own fallback.
 */
// i18n-exempt: the source's own question, answer and source labels from dashboard-builders.ts buildAgentQuestions.
export function buildInternalAgentQuestions(
  insights: readonly BettyInsight[],
): InternalAgentQuestion[] {
  const lead = insights[0];
  // i18n-exempt: the source's own question, answer and source labels from dashboard-builders.ts buildAgentQuestions.
  return [
    {
      question: "What is the strongest workforce planning signal right now?",
      answer: lead?.headline ?? "No approved signal is available.",
      source: "Approved insight stream",
    },
    {
      question: "What action should leadership discuss first?",
      answer: lead?.recommendation ?? "Use the highest impact workforce signal.",
      source: "Recommendation stream",
    },
    {
      question: "Which emerging capability needs action?",
      // gated-text-exempt: the source's own generic fallback answer, no client data
      answer: "Emerging requirements are being tracked.",
      source: "World Tomorrow requirements",
    },
    {
      question: "Can this answer be traced?",
      answer: lead?.provenance ?? "No provenance path is available.",
      source: "Why path",
    },
  ];
}

function provenanceSummary(rows: readonly AggregateRow[]): InternalProvenance {
  const groups = familyGroups(rows);
  const latest = (column: string): string | null => {
    const values = groups
      .map(({ metrics }) => textValue(metrics.latest, column))
      .filter((value): value is string => value !== null)
      .sort();
    return values.at(-1) ?? null;
  };
  const counts = groups.map(({ metrics }) => publishedCount(metrics.withoutSnapshotDate));
  return {
    families: groups.length,
    latestSnapshot: latest("latest_snapshot_date"),
    latestIngested: latest("latest_ingested_at"),
    filesWithoutDate: counts.every((count) => count !== null)
      ? counts.reduce((total, count) => total + (count ?? 0), 0)
      : null,
  };
}

/** Builds the Source Controls view from the rows of `agg_internal_native`, for the SG scope. */
export function buildInternalData(
  rows: readonly AggregateRow[],
  insights: readonly BettyInsight[] = [],
): InternalData {
  const scoped = rows.filter((row) => row.country === INTERNAL_COUNTRY);
  return {
    questions: buildInternalAgentQuestions(insights),
    provenance: provenanceSummary(sliceRows(scoped, "freshness")),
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
 * The agent questions' insight stream. An unimported stream is not a load
 * failure: the questions fall back to the source's own no-signal answers.
 */
async function loadInsightCards(): Promise<BettyInsight[]> {
  try {
    return await fetchInsightCards({ country: INTERNAL_COUNTRY, sector: "all" });
  } catch (error) {
    if (isMissingBettyTable(error)) return [];
    throw error;
  }
}

/**
 * Reads the Source Controls rows for SG, the one scope the table holds.
 * Null means `agg_internal_native` is not imported yet, and the view shows its unavailable state.
 */
export async function fetchBettyInternal(): Promise<InternalData | null> {
  try {
    const rows = await readNativeAggregate("agg_internal_native", INTERNAL_COUNTRY);
    return buildInternalData(rows, await loadInsightCards());
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    throw error;
  }
}
