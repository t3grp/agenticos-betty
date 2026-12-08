import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
import { landscapeCount, type LandscapeData, type LandscapePoint } from "./landscape";

// Pyramid overlay (source: landscape-pyramid-overlay.tsx)
// Market demand vs internal census by role family, from
// dashboard_role_family_comparison_rollup. Market postings exist only for
// some countries; zero demand everywhere means no market data, not zero
// market demand.

export type PyramidOverlayRow = {
  role: string;
  supply: number | null;
  demand: number | null;
};

export type PyramidOverlay = {
  rows: PyramidOverlayRow[];
  hasDemand: boolean;
};

const JOINING_WORDS = new Set(["and", "of", "the", "for", "in", "to", "with", "or"]);

/** Role family names arrive title-cased word by word: "Data, Ai, And Analytics" reads "Data, AI, and Analytics". */
export function roleFamilyLabel(value: string): string {
  return value
    .split(" ")
    .map((word, index) => {
      const bare = word.replace(/[^a-z]/gi, "").toLowerCase();
      if (bare === "ai") return word.replace(/ai/i, "AI");
      return index > 0 && JOINING_WORDS.has(bare) ? word.toLowerCase() : word;
    })
    .join(" ");
}

export function buildPyramidOverlay(comparison: LandscapeData["comparison"]): PyramidOverlay {
  const rows = comparison
    .map((row) => ({
      role: roleFamilyLabel(row.label),
      supply: row.supply,
      demand: row.demand,
    }))
    .filter((row) => row.role && row.supply !== null && row.demand !== null);
  return { rows, hasDemand: rows.some((row) => Number(row.demand) > 0) };
}

// Mapped role families (source: landscape-pyramid-overlay.tsx, Early.8)
// The mapped count is the families with mapped internal headcount; the
// week-on-week change compares the live count with the latest
// role_family_mapping_snapshot row at least 7 days old. It stays hidden
// until such a snapshot exists.

/**
 * False until the snapshot table and the live count use one definition of a mapped family
 * (supply above 0, or a floor of 5 on both sides). Flip only with that change made.
 */
export const MAPPED_CHANGE_COMPARABLE = false;

export type MappedRoleFamilies = {
  count: number | null;
  change: string | null;
};

export function formatMappedChange(delta: number, since: string): string | null {
  if (!Number.isFinite(delta) || typeof since !== "string" || !since) return null;
  const date = new Date(`${since}T00:00:00Z`);
  const sinceLabel = Number.isNaN(date.getTime())
    ? since
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  // i18n-exempt: formatted delta label; the sign, count and date are data, and the surrounding copy is translated.
  return `${sign}${Math.abs(delta).toLocaleString()} vs ${sinceLabel}`;
}

/**
 * Mapped count from the complete family population (LandscapeData.mappedRoleFamilies);
 * change from the snapshot table. Country-scoped; sector scopes have no family rows
 * in the source either.
 */
export function buildMappedRoleFamilies(
  count: number | null,
  snapshots: BettyRow[],
): MappedRoleFamilies {
  // The live count keeps only families with supply of at least 5 (landscapeCount), while the
  // snapshot table counts supply above 0. The two definitions differ, so a week-on-week change
  // taken across them can show a false fall. Until the snapshot is taken on the same definition,
  // the count is shown and the change is withheld.
  if (!MAPPED_CHANGE_COMPARABLE) return { count, change: null };
  return { count, change: weekOnWeekMapped(count, snapshots) };
}

/**
 * The change against the latest snapshot at least 7 days older than the newest one, or null.
 * Only called once the definitions match (see MAPPED_CHANGE_COMPARABLE).
 */
export function weekOnWeekMapped(count: number | null, snapshots: BettyRow[]): string | null {
  const dated = snapshots
    .flatMap((row) => {
      const date = String(row.snapshot_date ?? "");
      const mapped = landscapeCount(row.mapped_role_family_count);
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && mapped !== null ? [{ date, mapped }] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const latest = dated[0];
  if (!latest || count === null) return null;
  const latestTime = Date.parse(`${latest.date}T00:00:00Z`);
  const prior = dated.find(
    (row) => latestTime - Date.parse(`${row.date}T00:00:00Z`) >= 7 * 86_400_000,
  );
  if (!prior) return null;
  return formatMappedChange(count - prior.mapped, prior.date);
}

/** Snapshots for the mapped-families change; the count itself comes from the comparison rows. */
export async function fetchLandscapeSnapshots(country: string): Promise<BettyRow[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    try {
      const page = await readBettyRows("role_family_mapping_snapshot", {
        columns: ["snapshot_date", "country_code", "mapped_role_family_count", "captured_at"],
        filters: [{ column: "country_code", op: "eq", value: country }],
        limit: 100,
        skip,
      });
      rows.push(...page);
      if (page.length < 100) return rows;
    } catch (error) {
      if (
        error instanceof BettyTableError &&
        /is not in AgenticOS Tables|has no column/.test(error.message)
      )
        return [];
      throw error;
    }
  }
  // i18n-exempt: diagnostic exception, displayed through the translated load error.
  throw new BettyTableError("Landscape snapshot exceeds Tables paging bound");
}

// Diamond overlay (source: "Client and diamond coverage" workbook chart)
// Categories that name missing data are stated, not ranked — same rule as
// the source RankedKnown (isUnknownCategory).

/** Category labels that name missing data rather than a category. */
export function isUnknownCategory(label: string): boolean {
  return /^(unspecified|unknown|unclassified|n\/a|none|-|—)$|unmapped|not provided/i.test(
    label.trim(),
  );
}

export type DiamondOverlay = {
  rows: LandscapePoint[];
  /**
   * Share of the workforce with no client coverage recorded, in percent — the
   * unit of the source chart (RankedKnown `unit="percent"`), not a headcount.
   * Null when any contributing category has no share, known or unknown: a total
   * minus the visible parts would reveal a suppressed value, so the total fails closed.
   */
  unknownTotal: number | null;
};

export function buildDiamondOverlay(rows: LandscapePoint[]): DiamondOverlay {
  const ranked = rows.filter((row) => !isUnknownCategory(row.label));
  // The source chart is percent-unit: RankedKnown sums the percent column.
  // A share that is not available is withheld, never summed as zero.
  const shares = rows.filter((row) => isUnknownCategory(row.label)).map((row) => row.percent);
  const known = shares.filter((share): share is number => share !== null);
  // A suppressed known category is missing from the ranked rows, so the total alone would
  // leak it: any row without a share withholds the total.
  const anySuppressed = rows.some((row) => row.percent === null);
  const unknownTotal =
    !anySuppressed && known.length === shares.length
      ? known.reduce((total, share) => total + share, 0)
      : null;
  return { rows: ranked, unknownTotal };
}
