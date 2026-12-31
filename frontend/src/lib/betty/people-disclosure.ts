/**
 * Internal people figures are withheld on the Betty dashboard, as they are in betty-next. A
 * count over five is not a release: the figures stay out for every viewer, scope and refresh.
 * Turning one back on needs a reviewed release, not a setting.
 *
 * Two layers use this file. The pages render a withheld panel instead of the module, and
 * `readBettyRows` refuses the read, so a withheld row is never asked for. It governs what the
 * dashboard requests; who may open the tables themselves is set by their own grants.
 */
import type { BettyModuleId } from "./modules";

const WITHHELD_MODULES: ReadonlySet<BettyModuleId> = new Set<BettyModuleId>([
  "exec",
  "landscape",
  "readiness",
  "skills-gap",
  "reskilling",
  "automation",
  "jtbd",
  "action",
  "insights-to-be-tested",
  "internal",
]);

/** Whether the whole page is replaced by the withheld panel. */
export function isWithheldBettyModule(moduleId: BettyModuleId): boolean {
  return WITHHELD_MODULES.has(moduleId);
}

type TableRelease = {
  /** The slices that hold no internal people figure. Absent when the whole table is free of them. */
  slices?: readonly string[];
  withheldColumns?: readonly string[];
};

/** Rows that only mark a snapshot; they carry no figure. */
const SCOPE_SLICE = "__scope__";

/**
 * The reviewed tables. Anything not listed is withheld, so a new import stays out until someone
 * adds it here. Do not infer safety from a table's name.
 */
const RELEASED_TABLES: Readonly<Record<string, TableRelease>> = {
  // Public job postings and their sources. Employer headcount, talent flow, reviews, survey
  // sentiment and internal review counts are withheld.
  agg_market_native: {
    slices: [
      "companyCountrySplit",
      "companySectorSplit",
      "employmentTypeSplit",
      "jobStatusSplit",
      "postingKpis",
      "postingPriorityFlags",
      "roleFamilyDemand",
      "salaryBands",
      "salaryCoverage",
      "sectorPulse",
      "skillClusterDemand",
      "skillSignalFlags",
      "sourceConfidence",
      "topHiringCompanies",
      "workArrangementSplit",
    ],
  },
  // Open client roles. Candidate pipeline counts (`clusterGap`, `statusCounts`) are withheld.
  agg_ddss_native: {
    slices: [
      "actionSignals",
      "agingPressure",
      "channelCounts",
      "clientHotspots",
      "countryCounts",
      "gapFunnel",
      "priorityClients",
      "priorityCounts",
      "recruitingClients",
      "recruitingPriority",
      "recruitingSkills",
      "recruitingStatus",
      "sectorPulse",
      "skillDemand",
      "skillHeatmap",
      "totals",
      "urgentClients",
      "urgentPriority",
      "urgentSkills",
      "urgentStatus",
    ],
  },
  agg_synthesis_native: { slices: ["marketDemand"] },
  agg_sg_account_vision_native: {},
  // A source file's row count is a people count when the file holds one row per person.
  source_files: { withheldColumns: ["raw_row_count"] },
  dashboard_profiles: {},
  // National statistics published by data.gov.sg and the World Bank, and the import's own log.
  bee_observations: {},
  bee_sync_runs: {},
};

export class PeopleDisclosureError extends Error {
  constructor(what: string) {
    // i18n-exempt: a diagnostic thrown to the caller, never rendered.
    super(`"${what}" is withheld under the people disclosure policy`);
    this.name = "PeopleDisclosureError";
  }
}

export function isReleasedBettyTable(sourceName: string): boolean {
  return Object.hasOwn(RELEASED_TABLES, sourceName);
}

/** Whether a slice of this table may be read, so an empty panel can say it is withheld. */
export function isReleasedBettySlice(sourceName: string, slice: string): boolean {
  if (!isReleasedBettyTable(sourceName)) return false;
  return RELEASED_TABLES[sourceName]!.slices?.includes(slice) ?? true;
}

/**
 * The slices a read of this table must be limited to, or null when it needs no limit.
 * Throws for a withheld table or column, before anything is requested.
 */
export function releasedSlices(
  sourceName: string,
  columns: readonly string[],
): readonly string[] | null {
  if (!isReleasedBettyTable(sourceName)) throw new PeopleDisclosureError(sourceName);
  const release = RELEASED_TABLES[sourceName]!;
  const withheld = columns.find((column) => release.withheldColumns?.includes(column));
  if (withheld) throw new PeopleDisclosureError(`${sourceName}.${withheld}`);
  return release.slices ? [SCOPE_SLICE, ...release.slices] : null;
}
