/**
 * Betty Settings in BettyOS: the tab surface of betty-next's SettingsView
 * (components/betty/views/betty-module-views.tsx, views/settings-tabs.ts),
 * re-implemented against what exists in agenticos-betty.
 *
 * Source tabs (11), in source order: general, data-sources, knowledge-base,
 * invitations, missing-data, data-discrepancies, backups, bee-runs, ai-usage,
 * ask-betty-feedback, component-comments. In the source the non-admin tabs are
 * gated on feature flags (dashboard-data-sources, knowledge-base,
 * data-requests) and the admin tabs on an admin role — and data-discrepancies
 * is admin-only there too (isAdmin && data-requests). BettyOS has neither
 * feature flags nor a Betty admin role, so every non-admin tab is visible to
 * every Betty viewer (the section is already gated on `tables:view` by
 * BettyAccessGate) and the admin tabs are visible only to app admins
 * (`user.is_app_admin`), with the role mapping itself an open owner decision
 * (see betty-docs/port-notes-settings.md). One deliberate deviation beyond
 * that: data-discrepancies is shown to every Betty viewer here, not only
 * admins — it is a per-family aggregate rollup (no individual findings are
 * imported), and the section is already gated on `tables:view`; the admin
 * mapping is the open §5.4 owner decision.
 *
 * What is Tables-backed here (real reads, no invented data):
 * - data-sources: the imported "Betty · source_files" table.
 * - data-discrepancies: the imported "Betty · agg_data_quality_by_source_family"
 *   aggregate — a per-family rollup. Individual findings are NOT imported
 *   (data_quality_findings is excluded from the import), so there is no
 *   per-finding list to show.
 *
 * What is not built (pending panels, backend does not exist): the file upload
 * (no upload backend; the platform's /files/upload is user-scoped chat
 * attachments, not a Betty upload with time-limited download links), the
 * knowledge base (Knowledge stays hidden/404 in BettyOS), raising data
 * requests (no data-requests backend), and every admin tab (no admin APIs).
 */

import { readBettyRows, type BettyRow } from "./tables-source";
import type { CellValue } from "@/types/tables";

export const SETTINGS_TAB_IDS = [
  "general",
  "data-sources",
  "knowledge-base",
  "invitations",
  "missing-data",
  "data-discrepancies",
  "backups",
  "bee-runs",
  "ai-usage",
  "ask-betty-feedback",
  "component-comments",
] as const;

export type BettySettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

/** The source's admin-only tabs, in source order. */
export type BettySettingsAdminTabId =
  "invitations" | "backups" | "bee-runs" | "ask-betty-feedback" | "component-comments" | "ai-usage";

// i18n-exempt: backend route names. This constant ships in the client bundle to every Betty viewer,
// the same exposure as the old messages, which also shipped to every granted browser. The panel
// shows a route only on the admin-only tabs.
export const SETTINGS_ADMIN_ROUTES: Readonly<Record<BettySettingsAdminTabId, readonly string[]>> = {
  invitations: ["/api/admin/invites", "/api/admin/grants"],
  backups: ["/api/admin/backups"],
  "bee-runs": ["/api/admin/bee-runs"],
  "ask-betty-feedback": ["/api/admin/ask-betty-feedback"],
  "component-comments": ["/api/component-comments"],
  "ai-usage": ["/api/admin/ai-usage"],
};

export const SETTINGS_ADMIN_TABS: readonly BettySettingsAdminTabId[] = [
  "invitations",
  "backups",
  "bee-runs",
  "ai-usage",
  "ask-betty-feedback",
  "component-comments",
];

export function visibleSettingsTabs(isAppAdmin: boolean): BettySettingsTabId[] {
  return SETTINGS_TAB_IDS.filter(
    (tab) => isAppAdmin || !(SETTINGS_ADMIN_TABS as readonly BettySettingsTabId[]).includes(tab),
  );
}

export function resolveSettingsTab(
  requested: string | null,
  visible: readonly BettySettingsTabId[],
): BettySettingsTabId {
  return visible.includes(requested as BettySettingsTabId)
    ? (requested as BettySettingsTabId)
    : (visible[0] ?? "general");
}

function cellText(value: CellValue | undefined): string {
  if (value == null) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

function cellNumber(value: CellValue | undefined): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export type BettySettingsDataSource = {
  sourceFileId: string;
  sourceFamily: string;
  snapshotDate: string;
  ingestedAt: string;
  fileSha256: string;
  rawRowCount: number | null;
};

export function parseDataSourceRow(row: BettyRow): BettySettingsDataSource {
  return {
    sourceFileId: cellText(row.source_file_id),
    sourceFamily: cellText(row.source_family),
    snapshotDate: cellText(row.snapshot_date),
    ingestedAt: cellText(row.ingested_at),
    fileSha256: cellText(row.file_sha256),
    rawRowCount: cellNumber(row.raw_row_count),
  };
}

/**
 * The imported source_files rows, newest snapshot first. Bounded at 1,000
 * rows like the other Betty aggregate reads; more than that is an error,
 * not a truncated catalogue. Exactly 1,000 rows is legitimate: the page
 * past the bound is only fetched to prove it is empty.
 */
export async function fetchBettySettingsDataSources(): Promise<BettySettingsDataSource[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 1_000; skip += 100) {
    const page = await readBettyRows("source_files", {
      columns: [
        "source_file_id",
        "source_family",
        "snapshot_date",
        "ingested_at",
        "file_sha256",
        "raw_row_count",
      ],
      sort: { column: "snapshot_date", direction: "desc" },
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) {
      if (rows.length > 1_000) {
        // i18n-exempt: diagnostic, never displayed as UI copy.
        throw new Error("Betty · source_files exceeds the Settings paging bound (1,000 rows)");
      }
      return rows.map(parseDataSourceRow);
    }
  }
  // i18n-exempt: diagnostic, never displayed as UI copy.
  throw new Error("Betty · source_files exceeds the Settings paging bound (1,000 rows)");
}

export type BettyDataQualityStatus = "pass" | "warn" | "fail" | "unknown";

export type BettySettingsDataQualityRow = {
  sourceFamily: string;
  rawRowCount: number | null;
  findingCount: number | null;
  qualityStatus: BettyDataQualityStatus;
};

export function parseDataQualityRow(row: BettyRow): BettySettingsDataQualityRow {
  const status = cellText(row.quality_status);
  return {
    sourceFamily: cellText(row.source_family),
    rawRowCount: cellNumber(row.raw_row_count),
    findingCount: cellNumber(row.finding_count),
    // Anything else is unknown: defaulting to pass would show an invented status as real.
    qualityStatus: status === "pass" || status === "warn" || status === "fail" ? status : "unknown",
  };
}

/**
 * The imported data-quality rollup, one row per source family. This is the
 * only data-quality read BettyOS has: the per-finding rows behind it
 * (data_quality_findings) are not imported.
 */
export async function fetchBettySettingsDataQuality(): Promise<BettySettingsDataQualityRow[]> {
  const rows = await readBettyRows("agg_data_quality_by_source_family", {
    columns: ["source_family", "raw_row_count", "finding_count", "quality_status"],
    sort: { column: "source_family", direction: "asc" },
    limit: 100,
  });
  return rows.map(parseDataQualityRow);
}
