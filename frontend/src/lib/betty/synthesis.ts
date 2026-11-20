import {
  countCell,
  countTable,
  dateCell,
  familyGroups,
  formatCount,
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
import type { BettyCountryCode } from "./types";

export type SynthesisPanel = { id: string; status: PanelStatus; reason: PanelReason | null };

/**
 * Every panel of betty-next's country report (`lib/betty/country-report.ts`, pinned at
 * a62994725), in source order. `ported` and `partial` panels render from the approved
 * aggregate; `gap` panels state why they are not ported; `gated` panels link to #100.
 */
export const SYNTHESIS_PANELS: readonly SynthesisPanel[] = [
  { id: "hero.includedWorkforce", status: "ported", reason: null },
  { id: "hero.marketDemand", status: "partial", reason: "substitution" },
  { id: "hero.readiness", status: "gap", reason: "producer" },
  { id: "hero.actions", status: "gated", reason: "gated" },
  { id: "hero.lastUpdated", status: "partial", reason: "substitution" },
  { id: "score.workforceShape", status: "gap", reason: "score" },
  { id: "score.readiness", status: "gap", reason: "score" },
  { id: "score.marketPressure", status: "gap", reason: "score" },
  { id: "score.actionCapacity", status: "gated", reason: "gated" },
  { id: "score.evidenceQuality", status: "partial", reason: "score" },
  { id: "signal.capabilityAdvantage", status: "gap", reason: "narrative" },
  { id: "signal.actionLever", status: "gated", reason: "gated" },
  { id: "signal.demandPocket", status: "gap", reason: "narrative" },
  { id: "signal.capabilityGap", status: "gap", reason: "narrative" },
  { id: "signal.evidenceGap", status: "gap", reason: "narrative" },
  { id: "signal.actionBacklog", status: "gated", reason: "gated" },
  { id: "peers.countries", status: "partial", reason: "producer" },
  { id: "trends.rows", status: "gap", reason: "producer" },
  { id: "intelligence.updates", status: "gap", reason: "narrative" },
  { id: "fundamentals.rows", status: "partial", reason: "substitution" },
  { id: "chapter.headcountMix", status: "partial", reason: "substitution" },
  { id: "chapter.capabilityCoverage", status: "gap", reason: "producer" },
  { id: "chapter.demandSignals", status: "partial", reason: "producer" },
  { id: "chapter.actionMix", status: "gated", reason: "gated" },
  { id: "chapter.sourceStatus", status: "partial", reason: "substitution" },
  { id: "chapter.evidenceCoverage", status: "partial", reason: "substitution" },
  { id: "chapter.governance", status: "partial", reason: "substitution" },
  { id: "conclusion.narrative", status: "gap", reason: "narrative" },
];

export const SYNTHESIS_TABLE_IDS = [
  "chapter.headcountMix",
  "peers.countries",
  "chapter.demandSignals",
  "chapter.sourceStatus",
  "chapter.evidenceCoverage",
  "chapter.governance",
] as const;
export type SynthesisTableId = (typeof SYNTHESIS_TABLE_IDS)[number];

/** Panels whose rows are all-country figures, repeated under each country. */
export const SYNTHESIS_ALL_COUNTRY_PANELS: readonly SynthesisTableId[] = [
  "chapter.sourceStatus",
  "chapter.governance",
];

/** Panels whose counts also include the SEA-wide cards, beside the country in the filter. */
export const SYNTHESIS_SEA_CARD_PANELS: readonly SynthesisTableId[] = ["chapter.evidenceCoverage"];

export function isSynthesisTableId(id: string): id is SynthesisTableId {
  return (SYNTHESIS_TABLE_IDS as readonly string[]).includes(id);
}

/**
 * One row of the source report's fundamentals (`country-report.ts`
 * `fundamentals()`): label, value and the evidence detail behind it. Labels and
 * pending-state details are the source's own words.
 */
export type SynthesisFundamental = { label: string; value: AggregateCell; detail: string };

export type SynthesisData = {
  hero: {
    includedWorkforce: AggregateCell;
    marketDemand: AggregateCell;
    lastUpdated: AggregateCell;
  };
  tables: Record<SynthesisTableId, AggregateTable>;
  fundamentals: SynthesisFundamental[];
};

// i18n-exempt: source level labels; they match the aggregate's own labels and display as the source gives them.
const LEVEL_ORDER: readonly string[] = [
  "MD",
  "Senior Manager",
  "Manager",
  "Consultant",
  "Associate",
  "Analyst",
  "Unclassified",
];
const COUNTRIES: readonly BettyCountryCode[] = ["SG", "TH", "MY", "ID"];
const WITHHELD: AggregateCell = { kind: "withheld" };

function rowFor(
  rows: readonly AggregateRow[],
  country: string,
  slice: string,
  key: string,
): AggregateRow | undefined {
  return rows.find((row) => row.country === country && row.slice === slice && row.key === key);
}

function sliceRows(rows: readonly AggregateRow[], slice: string): AggregateRow[] {
  return rows.filter((row) => row.slice === slice);
}

function levelRank(label: string): number {
  const index = LEVEL_ORDER.indexOf(label);
  return index === -1 ? LEVEL_ORDER.length : index;
}

/** Headcount and share per country. A share needs every country's count, so one withheld count withholds all shares. */
function peerTable(rows: readonly AggregateRow[]): AggregateTable {
  const headcounts = COUNTRIES.map((code) => ({
    code,
    count: publishedCount(rowFor(rows, code, "headcount", "employees")),
  }));
  const visible = headcounts.flatMap((entry) => (entry.count === null ? [] : [entry.count]));
  const total =
    visible.length === headcounts.length ? visible.reduce((sum, count) => sum + count, 0) : null;
  const share = new Intl.NumberFormat("en-SG", { style: "percent", maximumFractionDigits: 0 });
  return {
    columns: ["code", "headcount", "share"],
    rows: headcounts.map((entry): { label: string; cells: AggregateCell[] } => ({
      label: entry.code,
      cells: [
        entry.count === null ? WITHHELD : { kind: "value", text: formatCount(entry.count) },
        entry.count === null || total === null
          ? WITHHELD
          : { kind: "value", text: share.format(entry.count / total) },
      ],
    })),
  };
}

/** Source status per family. `warn` is the only status shown: it needs a visible critical count, and `pass` would disclose zero. */
function sourceStatusTable(rows: readonly AggregateRow[]): AggregateTable {
  return {
    columns: ["family", "files", "findings", "critical", "status"],
    rows: familyGroups(sliceRows(rows, "dataStatus")).map(
      ({ family, metrics }): { label: string; cells: AggregateCell[] } => ({
        label: family,
        cells: [
          countCell(metrics.files),
          countCell(metrics.findings),
          countCell(metrics.critical),
          publishedCount(metrics.critical) === null ? WITHHELD : { kind: "key", key: "warn" },
        ],
      }),
    ),
  };
}

/**
 * The source report's five fundamentals, from the aggregate slices that carry
 * them. Headcount, demand and source status are live; capability coverage and
 * the action mix have no aggregate behind them, so they carry the source's own
 * pending label and fallback detail instead of an invented figure.
 */
function fundamentalsTable(
  scoped: readonly AggregateRow[],
  country: string,
): SynthesisFundamental[] {
  const mix = sliceRows(scoped, "headcountMix")
    .map((row) => ({ label: row.key, count: publishedCount(row) }))
    .filter((entry): entry is { label: string; count: number } => entry.count !== null)
    .sort((a, b) => b.count - a.count);
  const top = mix[0];
  const demand = rowFor(scoped, country, "marketDemand", "postings");
  // i18n-exempt: source pending label and fallback details from country-report.ts fundamentals().
  const pending: AggregateCell = { kind: "value", text: "Coverage review" };
  // i18n-exempt: source fundamental labels and fallback details from country-report.ts fundamentals().
  return [
    {
      label: "Headcount mix", // i18n-exempt: source fundamental label; matches the chapter panel title by design.
      value: countCell(rowFor(scoped, country, "headcount", "employees")),
      detail:
        top === undefined
          ? "Workforce split is under review"
          : `${top.label} ${formatCount(top.count)}`,
    },
    {
      label: "Capability coverage", // i18n-exempt: source fundamental label; matches the chapter panel title by design.
      value: pending,
      detail: "Capability evidence is limited in the current report scope",
    },
    {
      label: "Demand signals", // i18n-exempt: source fundamental label; matches the chapter panel title by design.
      value: countCell(demand),
      detail:
        textValue(demand, "label") ??
        "External market signals are limited in the current report scope",
    },
    {
      label: "Action mix", // i18n-exempt: source fundamental label; matches the chapter panel title by design.
      value: pending,
      detail: "Build, buy, borrow, and rent options are limited in the current report scope",
    },
    {
      label: "Source status", // i18n-exempt: source fundamental label; matches the chapter panel title by design.
      value: dateCell(
        textValue(rowFor(scoped, country, "freshness", "latest"), "latest_snapshot_date"),
      ),
      detail: `${sliceRows(scoped, "freshness").length} market update rows`,
    },
  ];
}

/** Builds the Synthesis view for one country from the rows of `agg_synthesis_native`. */
export function buildSynthesisData(
  rows: readonly AggregateRow[],
  country: BettyCountryCode,
): SynthesisData {
  const scoped = rows.filter((row) => row.country === country);
  return {
    hero: {
      includedWorkforce: countCell(rowFor(scoped, country, "headcount", "employees")),
      marketDemand: countCell(rowFor(scoped, country, "marketDemand", "postings")),
      lastUpdated: dateCell(
        textValue(rowFor(scoped, country, "freshness", "latest"), "latest_snapshot_date"),
      ),
    },
    fundamentals: fundamentalsTable(scoped, country),
    tables: {
      "chapter.headcountMix": countTable(
        ["level", "headcount"],
        sliceRows(scoped, "headcountMix").sort(
          (left, right) => levelRank(left.key) - levelRank(right.key),
        ),
        (row) => row.key,
      ),
      "peers.countries": peerTable(rows),
      "chapter.demandSignals": countTable(
        ["measure", "postings"],
        sliceRows(scoped, "marketDemand"),
        (row) => textValue(row, "label") ?? row.key,
      ),
      "chapter.sourceStatus": sourceStatusTable(scoped),
      "chapter.evidenceCoverage": countTable(
        ["coverage", "cards"],
        sliceRows(scoped, "evidence"),
        (row) => textValue(row, "label") ?? row.key,
      ),
      "chapter.governance": countTable(
        ["severity", "checks"],
        sliceRows(scoped, "governance"),
        (row) => row.key,
      ),
    },
  };
}

/**
 * Reads the Synthesis rows for every country, so the peer table can compare them.
 * Null means `agg_synthesis_native` is not imported yet, and the view shows its unavailable state.
 */
export async function fetchBettySynthesis(
  country: BettyCountryCode,
): Promise<SynthesisData | null> {
  try {
    return buildSynthesisData(await readNativeAggregate("agg_synthesis_native"), country);
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    throw error;
  }
}
