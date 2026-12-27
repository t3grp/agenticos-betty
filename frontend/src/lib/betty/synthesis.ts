import {
  countCell,
  dateCell,
  formatCount,
  isMissingBettyTable,
  publishedCount,
  readNativeAggregate,
  textValue,
  type AggregateCell,
  type AggregateRow,
} from "./native-aggregate";
import { isReleasedBettySlice } from "./people-disclosure";
import type { BettyCountryCode } from "./types";

/**
 * One row of the source report's fundamentals (`country-report.ts`
 * `fundamentals()`): stable label key, value and evidence detail. Imported
 * details stay in the response; fixed display copy is keyed for the gated catalog.
 */
export type SynthesisFundamentalLabel =
  "headcountMix" | "capabilityCoverage" | "demandSignals" | "actionMix" | "sourceStatus";
export type SynthesisFundamentalDetailKey =
  | "workforceSplitUnderReview"
  | "capabilityEvidenceLimited"
  | "externalSignalsLimited"
  | "actionOptionsLimited"
  | "latestSnapshot";
export type SynthesisSourceCopyCell = { kind: "sourceCopy"; key: "coverageReview" };
export type SynthesisFundamental = {
  label: SynthesisFundamentalLabel;
  value: AggregateCell | SynthesisSourceCopyCell;
  detail: string;
  detailKey?: SynthesisFundamentalDetailKey;
};

export type SynthesisPeer = {
  code: BettyCountryCode;
  headcount: AggregateCell;
  share: AggregateCell;
};

export type SynthesisData = {
  hero: {
    includedWorkforce: AggregateCell;
    marketDemand: AggregateCell;
    lastUpdated: AggregateCell;
  };
  fundamentals: SynthesisFundamental[];
  /** The other countries, in the source report's order. */
  peers: SynthesisPeer[];
  /** The peer whose headcount is nearest the selected country's, or null when any headcount is withheld. */
  closestPeer: BettyCountryCode | null;
};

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

/** The latest snapshot date. A date that may not be read is withheld, not missing. */
function snapshotCell(rows: readonly AggregateRow[], country: string): AggregateCell {
  const date = textValue(rowFor(rows, country, "freshness", "latest"), "latest_snapshot_date");
  return date === null && !isReleasedBettySlice("agg_synthesis_native", "freshness")
    ? WITHHELD
    : dateCell(date);
}

/**
 * Every other country's headcount and share. A share needs every country's count, so one withheld
 * count withholds all shares, and the nearest peer too.
 */
function peerRead(
  rows: readonly AggregateRow[],
  country: BettyCountryCode,
): Pick<SynthesisData, "peers" | "closestPeer"> {
  const headcounts = COUNTRIES.map((code) => ({
    code,
    count: publishedCount(rowFor(rows, code, "headcount", "employees")),
  }));
  const visible = headcounts.flatMap(({ code, count }) =>
    count === null ? [] : [{ code, count }],
  );
  const complete = visible.length === headcounts.length;
  const total = visible.reduce((sum, { count }) => sum + count, 0);
  const own = visible.find(({ code }) => code === country)?.count ?? 0;
  const share = new Intl.NumberFormat("en-SG", { style: "percent", maximumFractionDigits: 0 });
  const nearest = visible
    .filter(({ code }) => code !== country)
    .sort((left, right) => Math.abs(left.count - own) - Math.abs(right.count - own))[0];
  return {
    peers: headcounts
      .filter(({ code }) => code !== country)
      .map(({ code, count }) => ({
        code,
        headcount: count === null ? WITHHELD : { kind: "value", text: formatCount(count) },
        share:
          count === null || !complete
            ? WITHHELD
            : { kind: "value", text: share.format(count / total) },
      })),
    closestPeer: complete && nearest ? nearest.code : null,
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
  const demandLabel = textValue(demand, "label");
  const pending: SynthesisSourceCopyCell = { kind: "sourceCopy", key: "coverageReview" };
  return [
    {
      label: "headcountMix",
      value: countCell(rowFor(scoped, country, "headcount", "employees")),
      detail: top === undefined ? "" : `${top.label} ${formatCount(top.count)}`,
      ...(top === undefined ? { detailKey: "workforceSplitUnderReview" as const } : {}),
    },
    {
      label: "capabilityCoverage",
      value: pending,
      detail: "",
      detailKey: "capabilityEvidenceLimited",
    },
    {
      label: "demandSignals",
      value: countCell(demand),
      detail: demandLabel ?? "",
      ...(demandLabel === null ? { detailKey: "externalSignalsLimited" as const } : {}),
    },
    {
      label: "actionMix",
      value: pending,
      detail: "",
      detailKey: "actionOptionsLimited",
    },
    {
      label: "sourceStatus",
      value: snapshotCell(scoped, country),
      detail: "",
      detailKey: "latestSnapshot",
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
      lastUpdated: snapshotCell(scoped, country),
    },
    fundamentals: fundamentalsTable(scoped, country),
    ...peerRead(rows, country),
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
