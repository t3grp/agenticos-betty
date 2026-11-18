// SYNTHETIC. Invented aggregate rows in the shape agg_synthesis_native and agg_internal_native return.
// `suppress` applies the SQL's rule: in a group holding a cell under five, that cell and the
// smallest visible cell are withheld, so a total cannot give the hidden value back.
import type { AggregateRow } from "@/lib/betty/native-aggregate";

function row(
  country: string,
  slice: string,
  key: string,
  values: Record<string, unknown>,
): AggregateRow {
  return { country, slice, key, withheld: false, values };
}

/** The SQL's `group_key` for a fixture row. */
function groupOf(item: AggregateRow): string {
  const metric = item.values.metric;
  if (item.slice === "dataStatus" || item.slice === "quality")
    return `${String(item.values.label)}/${
      metric === "files" || metric === "sourceFiles" || metric === "rawRows"
        ? "volume"
        : "findings"
    }`;
  if (metric === "withoutSnapshotDate") return "family";
  return String(item.values.group_key ?? "");
}

function suppress(rows: AggregateRow[]): AggregateRow[] {
  const counted = (item: AggregateRow) => typeof item.values.count === "number";
  const key = (item: AggregateRow) =>
    `${item.country}|${item.slice}|${groupOf(item)}`;
  const groups = new Map<string, number[]>();
  for (const item of rows.filter(counted))
    groups.set(key(item), [
      ...(groups.get(key(item)) ?? []),
      item.values.count as number,
    ]);
  const hiddenMix = new Set(
    rows
      .filter((item) => item.slice === "headcountMix" && counted(item))
      .filter((item) => {
        const counts = groups.get(key(item)) ?? [];
        const visible = counts.filter((n) => n >= 5);
        const n = item.values.count as number;
        return n < 5 || (counts.some((c) => c < 5) && n === Math.min(...visible));
      })
      .map((item) => item.country),
  );
  return rows.map((item) => {
    if (!counted(item)) return item;
    // The SQL hides a country total whenever one of its level cells is hidden.
    if (item.slice === "headcount" && hiddenMix.has(item.country))
      return { ...item, withheld: true, values: { ...item.values, count: undefined } };
    const counts = groups.get(key(item)) ?? [];
    const visible = counts.filter((n) => n >= 5);
    const n = item.values.count as number;
    const hidden =
      n < 5 || (counts.some((c) => c < 5) && n === Math.min(...visible));
    return hidden
      ? {
          ...item,
          withheld: true,
          values: { ...item.values, count: undefined },
        }
      : item;
  });
}

export const synthesisRows: AggregateRow[] = suppress([
  row("SG", "headcount", "employees", {
    count: 412,
    label: "Included workforce",
  }),
  row("TH", "headcount", "employees", { count: 188 }),
  row("MY", "headcount", "employees", { count: 236 }),
  row("ID", "headcount", "employees", { count: 97 }),
  ...(
    [
      ["MD", 14],
      ["Senior Manager", 38],
      ["Manager", 91],
      ["Consultant", 132],
      ["Associate", 84],
      ["Analyst", 50],
      ["Unclassified", 3],
    ] as const
  ).map(([level, count]) => row("SG", "headcountMix", level, { count })),
  row("SG", "marketDemand", "postings", { count: 1284, label: "Job postings" }),
  row("SG", "freshness", "latest", { latest_snapshot_date: "2026-11-01" }),
  row("SG", "dataStatus", "atp_hc_fact/files", {
    label: "atp_hc_fact",
    metric: "files",
    count: 12,
  }),
  row("SG", "dataStatus", "atp_hc_fact/findings", {
    label: "atp_hc_fact",
    metric: "findings",
    count: 41,
  }),
  row("SG", "dataStatus", "atp_hc_fact/critical", {
    label: "atp_hc_fact",
    metric: "critical",
    count: 7,
  }),
  row("SG", "dataStatus", "market_sources/files", {
    label: "market_sources",
    metric: "files",
    count: 26,
  }),
  row("SG", "dataStatus", "market_sources/findings", {
    label: "market_sources",
    metric: "findings",
    count: 18,
  }),
  row("SG", "dataStatus", "market_sources/critical", {
    label: "market_sources",
    metric: "critical",
    count: 2,
  }),
  row("SG", "evidence", "withLink", {
    count: 63,
    label: "Cards with an evidence link",
  }),
  row("SG", "evidence", "noLink", {
    count: 9,
    label: "Cards without an evidence link",
  }),
  row("SG", "governance", "error", { count: 6 }),
  row("SG", "governance", "warning", { count: 2 }),
]);

const sg = (slice: string, key: string, values: Record<string, unknown>) =>
  row("SG", slice, key, values);

export const internalRows: AggregateRow[] = suppress([
  sg("cards", "approved", { count: 72, label: "Approved insight cards" }),
  sg("cards", "scored", { count: 68, label: "Severity measured" }),
  sg("coverage", "withLink", {
    count: 63,
    label: "Cards with an evidence link",
  }),
  sg("coverage", "noLink", {
    count: 9,
    label: "Cards without an evidence link",
  }),
  sg("links", "validated", {
    group_key: "validation",
    count: 140,
    label: "Validated",
  }),
  sg("links", "pending", {
    group_key: "validation",
    count: 3,
    label: "Pending validation",
  }),
  sg("links", "source_row", {
    group_key: "evidence",
    count: 118,
    label: "Evidence type: source_row",
  }),
  sg("links", "derived", {
    group_key: "evidence",
    count: 25,
    label: "Evidence type: derived",
  }),
  sg("links", "resolved", {
    group_key: "source",
    count: 137,
    label: "Source resolved",
  }),
  sg("links", "missing", {
    group_key: "source",
    count: 6,
    label: "Source not found",
  }),
  sg("requirements", "high", {
    group_key: "priority",
    count: 44,
    label: "High",
  }),
  sg("requirements", "medium", {
    group_key: "priority",
    count: 31,
    label: "Medium",
  }),
  sg("requirements", "low", { group_key: "priority", count: 2, label: "Low" }),
  sg("requirements", "h1", {
    group_key: "horizon",
    count: 52,
    label: "Within 12 months",
  }),
  sg("requirements", "h3", {
    group_key: "horizon",
    count: 25,
    label: "One to three years",
  }),
  ...(
    [
      ["atp_hc_fact", 12, 48210, 41, 7],
      ["market_sources", 26, 91544, 18, 2],
      ["skills", 4, 3020, 6, 0],
    ] as const
  ).flatMap(([family, sourceFiles, rawRows, findings, critical]) =>
    Object.entries({ sourceFiles, rawRows, findings, critical }).map(
      ([metric, count]) =>
        sg("quality", `${family}/${metric}`, { label: family, metric, count }),
    ),
  ),
  sg("freshness", "atp_hc_fact/latest", {
    label: "atp_hc_fact",
    metric: "latest",
    latest_snapshot_date: "2026-11-01",
    latest_ingested_at: "2026-11-02T09:00:00Z",
  }),
  sg("freshness", "atp_hc_fact/undated", {
    label: "atp_hc_fact",
    metric: "withoutSnapshotDate",
    count: 0,
  }),
  sg("freshness", "market_sources/latest", {
    label: "market_sources",
    metric: "latest",
    latest_snapshot_date: "2026-10-15",
    latest_ingested_at: "2026-10-20T10:00:00Z",
  }),
  sg("freshness", "market_sources/undated", {
    label: "market_sources",
    metric: "withoutSnapshotDate",
    count: 6,
  }),
  sg("freshness", "skills/latest", {
    label: "skills",
    metric: "latest",
    latest_snapshot_date: null,
    latest_ingested_at: "2026-10-01T08:00:00Z",
  }),
]);
