/** Server-only read model for the guarded jobs research tables. */

import { cookies } from "next/headers";

import { bettyOrgId } from "@/lib/betty-access";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";
import { backendFetch } from "@/lib/server-api";
import type {
  CellValue,
  ColumnDef,
  RecordList,
  RecordQuery,
  TableList,
  TableRead,
} from "@/types/tables";

const TABLE_PREFIX = "Betty · research_"; // i18n-exempt: server-only table prefix/error, not UI copy
const PAGE_SIZE = 100;
const MAX_ROWS = 1_000;
const FINDING_COLUMNS = [
  "claim",
  "period_start",
  "period_end",
  "figure",
  "n",
  "unit",
  "figure_status",
  "withheld_reason",
  "source_url",
  "status",
  "check_status",
  "privacy_status",
] as const;
const BRIEF_COLUMNS = ["brief_date", "summary", "status", "privacy_status"] as const;

export type BettyJobsResearchFinding = {
  claim: string | null;
  period: string | null;
  figure: number | null;
  unit: "count" | "percent" | "ratio" | "currency" | null;
  withheldReason: "small_count" | "missing_count" | "other" | null;
  evidenceUrl: string | null;
};

export type BettyJobsResearchData = {
  brief: { date: string; summary: string } | null;
  findings: BettyJobsResearchFinding[];
};

type ServerTableSummary = Pick<TableRead, "id" | "name" | "archived_at">;
type ServerRecord = RecordList["items"][number];

function column(table: TableRead, label: string): ColumnDef {
  const found = table.columns.find((item) => item.label === label && !item.archived);
  if (!found) throw new Error("Research table schema is incomplete"); // i18n-exempt: server-only table prefix/error, not UI copy
  return found;
}

function filterValue(table: TableRead, label: string, value: string): string {
  const found = column(table, label);
  if (found.type !== "single_select") return value;
  const option = found.options.find((item) => item.label === value && !item.archived);
  if (!option) throw new Error("Research table schema is incomplete"); // i18n-exempt: server-only table prefix/error, not UI copy
  return option.id;
}

async function resolveTable(
  name: string,
  headers: Record<string, string>,
): Promise<TableRead | null> {
  const listing = await backendFetch<TableList>("/api/v1/tables", {
    headers,
    cache: "no-store",
    params: { q: name, skip: "0", limit: "100" },
  });
  const item = (listing?.items as ServerTableSummary[] | undefined)?.find(
    (candidate) => candidate.name === name && !candidate.archived_at,
  );
  // Not provisioned yet is an empty page, not a load error: the research
  // tables are created by scripts/betty/create_research_tables.py, and the
  // flag can be on before that runs. A table that exists with the wrong
  // schema still throws below, so misconfiguration stays visible.
  if (!item?.id) return null;
  return backendFetch<TableRead>(`/api/v1/tables/${encodeURIComponent(item.id)}`, {
    headers,
    cache: "no-store",
  });
}

async function queryRows(
  table: TableRead,
  columns: readonly string[],
  filters: { column: string; value: string }[],
  headers: Record<string, string>,
  sort?: string,
): Promise<Record<string, CellValue>[]> {
  const selectedColumns = columns.map((label) => column(table, label));
  const query: RecordQuery = {
    columns: selectedColumns.map((item) => item.id),
    filters: filters.map(({ column: label, value }) => ({
      column_id: column(table, label).id,
      op: "eq",
      value: filterValue(table, label, value),
    })),
    ...(sort ? { sort: { by: column(table, sort).id, direction: "desc" as const } } : {}),
    skip: 0,
    limit: PAGE_SIZE,
  };
  const rows: Record<string, CellValue>[] = [];
  for (let skip = 0; skip < MAX_ROWS; skip += PAGE_SIZE) {
    const page = await backendFetch<RecordList>(
      `/api/v1/tables/${encodeURIComponent(table.id)}/records/query`,
      {
        method: "POST",
        headers,
        cache: "no-store",
        body: JSON.stringify({ ...query, skip }),
      },
    );
    rows.push(
      ...(page?.items ?? []).map((record: ServerRecord) =>
        Object.fromEntries(
          selectedColumns.map((item) => [item.label, record.values[item.id] ?? null]),
        ),
      ),
    );
    if (!page?.has_more) return rows;
  }
  throw new Error("Research table exceeds the read limit"); // i18n-exempt: server-only table prefix/error, not UI copy
}

function optionLabel(table: TableRead, label: string, value: CellValue | undefined): string {
  const found = column(table, label);
  if (found.type !== "single_select") return typeof value === "string" ? value : "";
  return found.options.find((option) => option.id === value && !option.archived)?.label ?? "";
}

function text(value: CellValue | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeEvidenceUrl(value: CellValue | undefined): string | null {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function parseFinding(
  table: TableRead,
  row: Record<string, CellValue>,
): BettyJobsResearchFinding | null {
  if (
    optionLabel(table, "status", row.status) !== "verified" ||
    optionLabel(table, "check_status", row.check_status) !== "verified" ||
    optionLabel(table, "privacy_status", row.privacy_status) !== "pass"
  )
    return null;

  const figureStatus = optionLabel(table, "figure_status", row.figure_status);
  const rawUnit = optionLabel(table, "unit", row.unit);
  const unit = ["count", "percent", "ratio", "currency"].includes(rawUnit)
    ? (rawUnit as BettyJobsResearchFinding["unit"])
    : null;
  const rawFigure = row.figure;
  const sampleSize = row.n;
  const sampleSizeKnown = typeof sampleSize === "number" && Number.isSafeInteger(sampleSize);
  const sampleSizeBelowFloor =
    typeof sampleSize === "number" && Number.isSafeInteger(sampleSize) && sampleSize < 5;
  const figure =
    figureStatus === "value" &&
    typeof rawFigure === "number" &&
    Number.isFinite(rawFigure) &&
    unit !== null &&
    sampleSizeKnown &&
    typeof sampleSize === "number" &&
    sampleSize >= 5
      ? rawFigure
      : null;
  const withheldReasonLabel = optionLabel(table, "withheld_reason", row.withheld_reason);
  const withheldReason: BettyJobsResearchFinding["withheldReason"] =
    figure !== null
      ? null
      : sampleSizeBelowFloor
        ? "small_count"
        : withheldReasonLabel === "small_count" || withheldReasonLabel === "missing_count"
          ? withheldReasonLabel
          : figureStatus === "value" && !sampleSizeKnown
            ? "missing_count"
            : "other";
  return {
    // A free-text claim could repeat a withheld number, so withhold it with the figure.
    claim: figure === null ? null : text(row.claim),
    period: periodText(row.period_start, row.period_end),
    figure,
    unit: figure === null ? null : unit,
    withheldReason,
    evidenceUrl: safeEvidenceUrl(row.source_url),
  };
}

function parseBrief(
  table: TableRead,
  row: Record<string, CellValue>,
  now: Date,
): BettyJobsResearchData["brief"] {
  if (
    optionLabel(table, "status", row.status) !== "published" ||
    optionLabel(table, "privacy_status", row.privacy_status) !== "pass"
  )
    return null;

  const summary = text(row.summary);
  if (!summary) return null;
  return { date: text(row.brief_date) ?? singaporeDate(now), summary };
}

function periodText(start: CellValue | undefined, end: CellValue | undefined): string | null {
  const from = text(start);
  const to = text(end);
  const validDate = (value: string | null) => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (validDate(from) && validDate(to)) return from === to ? from : `${from} – ${to}`;
  if (validDate(from)) return from;
  if (validDate(to)) return to;
  return null;
}

function singaporeDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Read only the published, privacy-passed brief for today and findings that pass
 * both server-side verification filters. The sample size is read only on the server
 * to reapply the privacy floor, then discarded with withheld figures and claims.
 */
export async function fetchBettyJobsResearchData(now = new Date()): Promise<BettyJobsResearchData> {
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  const organizationId = bettyOrgId();
  if (!accessToken || !organizationId) throw new Error("Betty research access is unavailable"); // i18n-exempt: server-only table prefix/error, not UI copy
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "X-Organization-Id": organizationId,
  };

  const findingsTable = await resolveTable(`${TABLE_PREFIX}findings`, headers);
  const briefsTable = await resolveTable(`${TABLE_PREFIX}briefs`, headers);
  if (!findingsTable || !briefsTable) return { brief: null, findings: [] };
  const [findingRows, briefRows] = await Promise.all([
    queryRows(
      findingsTable,
      FINDING_COLUMNS,
      [
        { column: "status", value: "verified" },
        { column: "check_status", value: "verified" },
        { column: "privacy_status", value: "pass" },
      ],
      headers,
      "period_end",
    ),
    // research_briefs has no check_status field; betty_research_guard.review_rows(kind="brief") owns the summary's privacy and cited-finding checks.
    queryRows(
      briefsTable,
      BRIEF_COLUMNS,
      [
        { column: "brief_date", value: singaporeDate(now) },
        { column: "status", value: "published" },
        { column: "privacy_status", value: "pass" },
      ],
      headers,
      "brief_date",
    ),
  ]);

  const briefRow = briefRows[0];
  const brief = briefRow ? parseBrief(briefsTable, briefRow, now) : null;
  return {
    brief,
    findings: findingRows
      .map((row) => parseFinding(findingsTable, row))
      .filter((row): row is BettyJobsResearchFinding => row !== null),
  };
}
