import { z } from "zod";

import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

const PAGE_SIZE = 100;
/** Tables reads stop at 2,000 records. A longer aggregate is refused, never truncated. */
const MAX_PAGES = 20;
const payloadSchema = z.record(z.string(), z.unknown());

/** Betty withholds every count under this value, including zero. */
export const SMALL_CELL = 5;

/** The parity gap that gates row-level and owner-scoped views (M12, M16, M18). */
export const GATED_ISSUE_URL = "https://github.com/t3grp/agenticos-betty/issues/100";

export type AggregateRow = {
  country: string;
  slice: string;
  key: string;
  withheld: boolean;
  values: Record<string, unknown>;
};

/**
 * One table cell. `text` is source data. `key` names a catalog entry the view translates.
 * `withheld` and `notRecorded` are the two states a count or a date can hold instead of a value.
 */
export type AggregateCell =
  | { kind: "value"; text: string }
  | { kind: "key"; key: string }
  | { kind: "withheld" }
  | { kind: "notRecorded" };

export type AggregateTable = {
  columns: readonly string[];
  rows: readonly { label: string; cells: readonly AggregateCell[] }[];
};

/** Parses the rows an approved native aggregate returns. Scope markers carry no value and are dropped. */
export function parseAggregateRows(rows: BettyRow[]): AggregateRow[] {
  return rows
    .filter((row) => row.scope_marker !== true)
    .map((row) => {
      const raw = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
      return {
        country: String(row.country_code),
        slice: String(row.slice_key),
        key: String(row.row_key),
        withheld: row.withheld === true,
        values: payloadSchema.parse(raw),
      };
    });
}

/** The count to show, or null. Null covers a withheld row and any value under the small-cell rule. */
export function publishedCount(row: AggregateRow | undefined): number | null {
  if (row === undefined || row.withheld) return null;
  const count = row.values.count;
  return typeof count === "number" && count >= SMALL_CELL ? count : null;
}

/** Source number format: en-SG grouping, as betty-next's country report. */
export function formatCount(count: number): string {
  return new Intl.NumberFormat("en-SG").format(count);
}

export function textValue(row: AggregateRow | undefined, field: string): string | null {
  const value = row?.values[field];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Panel states a parity module shows. `gated` links to #100, and `gap` says why the panel is not ported. */
export type PanelStatus = "ported" | "partial" | "gap" | "gated";
export type PanelReason =
  "producer" | "narrative" | "score" | "substitution" | "gated" | "suppression" | "rowText";

/** Rows grouped by their family (the `label` field), keyed by each row's `metric` field. */
export function familyGroups(
  rows: readonly AggregateRow[],
): { family: string; metrics: Record<string, AggregateRow | undefined> }[] {
  const families = new Map<string, Record<string, AggregateRow | undefined>>();
  for (const row of rows) {
    const family = textValue(row, "label") ?? row.key;
    const metrics = families.get(family) ?? {};
    metrics[textValue(row, "metric") ?? row.key] = row;
    families.set(family, metrics);
  }
  return [...families].map(([family, metrics]) => ({ family, metrics }));
}

export function countCell(row: AggregateRow | undefined): AggregateCell {
  const count = publishedCount(row);
  return count === null ? { kind: "withheld" } : { kind: "value", text: formatCount(count) };
}

/** A date from the source. A null date means the source recorded none, which is not a withheld value. */
export function dateCell(text: string | null): AggregateCell {
  return text === null ? { kind: "notRecorded" } : { kind: "value", text };
}

export function countTable(
  columns: readonly string[],
  rows: readonly AggregateRow[],
  label: (row: AggregateRow) => string,
): AggregateTable {
  return { columns, rows: rows.map((row) => ({ label: label(row), cells: [countCell(row)] })) };
}

/**
 * True when the read failed because the "Betty · <name>" table is not in AgenticOS Tables yet,
 * which is the state of an aggregate before its first import. Other failures stay errors.
 */
export function isMissingBettyTable(error: unknown): boolean {
  return error instanceof BettyTableError && /is not in AgenticOS Tables/.test(error.message);
}

/**
 * Every row of one approved native aggregate, in the all-sector scope. A country
 * filter narrows the read; without it the rows for every country come back.
 */
export async function readNativeAggregate(
  sourceName: string,
  country?: string,
): Promise<AggregateRow[]> {
  const rows: BettyRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await readBettyRows(sourceName, {
      columns: [
        "country_code",
        "sector_scope",
        "slice_key",
        "row_key",
        "payload",
        "withheld",
        "scope_marker",
      ],
      filters: [
        ...(country === undefined
          ? []
          : [{ column: "country_code", op: "eq" as const, value: country }]),
        { column: "sector_scope", op: "eq" as const, value: "all" },
      ],
      limit: PAGE_SIZE,
      skip: page * PAGE_SIZE,
    });
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return parseAggregateRows(rows);
  }
  // i18n-exempt: internal diagnostic, rendered through the translated query error.
  throw new BettyTableError(`"${sourceName}" exceeds the Tables paging bound`);
}
