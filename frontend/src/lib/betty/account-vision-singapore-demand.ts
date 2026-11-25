import {
  familyGroups,
  isMissingBettyTable,
  publishedCount,
  readNativeAggregate,
  SMALL_CELL,
  textValue,
  type AggregateRow,
} from "./native-aggregate";

const SOURCE = "agg_sg_account_vision_native";
const COUNTRY = "SG";
const TOTAL_FAMILY = "total";
const SNAPSHOT_FAMILY = "snapshot";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One family's published cells. Null is a withheld cell and renders blank. */
export type FamilyDemand = {
  open: number | null;
  /** A whole percent of all Singapore roles. */
  share: number | null;
  critical: number | null;
  over90: number | null;
};

export type SingaporeDemand = {
  /** The aggregate's snapshot date, as YYYY-MM-DD. Null when the table carries none. */
  asOf: string | null;
  /** Keyed by the deck family slug. A family the table does not hold has no entry. */
  families: Record<string, FamilyDemand>;
};

type Metrics = Record<string, AggregateRow | undefined>;

/** A count the rest of its parent cannot reveal: parent minus count of 1 to 4 would name a withheld cell. */
function complementHidden(parent: number, count: number): boolean {
  const rest = parent - count;
  return rest >= 1 && rest < SMALL_CELL;
}

function publishedPercent(row: AggregateRow | undefined): number | null {
  const percent = row?.values.percent;
  if (row === undefined || row.withheld || typeof percent !== "number") return null;
  return percent;
}

/**
 * Masks one family again on the server, whatever the producer already withheld: a count under
 * five, a count whose complement is one to four, and a metric whose family count is masked.
 */
function maskFamily(metrics: Metrics, total: number | null): FamilyDemand {
  const open = publishedCount(metrics.open);
  const shown = open !== null && (total === null || !complementHidden(total, open)) ? open : null;
  const metric = (row: AggregateRow | undefined): number | null => {
    const count = publishedCount(row);
    return shown !== null && count !== null && !complementHidden(shown, count) ? count : null;
  };
  return {
    open: shown,
    share: shown !== null && total !== null ? publishedPercent(metrics.share) : null,
    critical: metric(metrics.critical),
    over90: metric(metrics.over90),
  };
}

/** The snapshot date, or null when the row is absent or not a plain date. */
function snapshotDate(metrics: Metrics | undefined): string | null {
  const asOf = textValue(metrics?.asOf, "as_of");
  return asOf !== null && ISO_DATE.test(asOf) ? asOf : null;
}

/**
 * Reads the Singapore demand aggregate for the families table. A table not yet imported
 * returns null and the table stays blank; any other read failure is thrown.
 */
export async function fetchSingaporeDemand(): Promise<SingaporeDemand | null> {
  let rows: AggregateRow[];
  try {
    rows = await readNativeAggregate(SOURCE, COUNTRY);
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    throw error;
  }
  const groups = new Map(familyGroups(rows).map(({ family, metrics }) => [family, metrics]));
  const total = publishedCount(groups.get(TOTAL_FAMILY)?.open);
  const families: Record<string, FamilyDemand> = {};
  for (const [family, metrics] of groups) {
    if (family === TOTAL_FAMILY || family === SNAPSHOT_FAMILY) continue;
    families[family] = maskFamily(metrics, total);
  }
  return { asOf: snapshotDate(groups.get(SNAPSHOT_FAMILY)), families };
}
