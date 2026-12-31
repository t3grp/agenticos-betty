import { z } from "zod";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

/**
 * Published labour-market statistics that BEE collects from data.gov.sg and the World Bank.
 * They describe a whole country, never a person or a single job ad. Every figure must come from
 * the one active import and still be cleared for use; anything else is left out.
 */

export type OfficialUnit = "percent" | "sgd" | "per_thousand" | "count";
type Series = { key: string; indicator: string; unit: OfficialUnit };
type Source = {
  binding: string;
  publisher: "mom" | "dos" | "worldbank";
  url: string;
  series: Series[];
};

const dataset = (id: string) => `https://data.gov.sg/datasets/${id}/view`;
const worldBank = (
  binding: string,
  key: string,
  indicator: string,
  unit: OfficialUnit = "percent",
): Source => ({
  binding,
  publisher: "worldbank",
  url: `https://data.worldbank.org/indicator/${indicator}`,
  series: [{ key, indicator, unit }],
});

// i18n-exempt: indicator names are the publishers' data keys, matched exactly and never rendered.
export const OFFICIAL_SOURCES: Readonly<Record<string, readonly Source[]>> = {
  SG: [
    {
      binding: "SG:mom_unemployment",
      publisher: "mom",
      url: dataset("d_b816a930bca0eb19fdf20fcbfcdd4c39"),
      series: [
        { key: "unemployment", indicator: "Total Unemployment Rate, (SA)", unit: "percent" },
        {
          key: "residentUnemployment",
          indicator: "Resident Unemployment Rate, (SA)",
          unit: "percent",
        },
      ],
    },
    {
      binding: "SG:mom_median_income",
      publisher: "mom",
      url: dataset("d_9cd9c40f22a4e45cac8f8b9d895fd5ce"),
      series: [{ key: "medianIncome", indicator: "median_income_incl_emp_cpf", unit: "sgd" }],
    },
    {
      binding: "SG:mom_retrenchments",
      publisher: "mom",
      url: dataset("d_5c9068e2c0331bb2aadea9eeac579ae8"),
      series: [
        { key: "retrenchment", indicator: "incidence_of_retrenchment", unit: "per_thousand" },
      ],
    },
    {
      binding: "SG:dos_population",
      publisher: "dos",
      url: dataset("d_3d227e5d9fdec73f3bcadce671c333a6"),
      series: [{ key: "population", indicator: "Total Population", unit: "count" }],
    },
    worldBank("SG:worldbank_gdp", "gdpGrowth", "NY.GDP.MKTP.KD.ZG"),
    worldBank("SG:worldbank_tertiary_enrolment", "tertiaryEnrolment", "SE.TER.ENRR"),
    worldBank("SG:worldbank_vulnerable_employment", "vulnerableEmployment", "SL.EMP.VULN.ZS"),
  ],
  TH: [
    worldBank("TH:worldbank_unemployment", "unemployment", "SL.UEM.TOTL.ZS"),
    worldBank("TH:worldbank_youth_unemployment", "youthUnemployment", "SL.UEM.1524.ZS"),
    worldBank("TH:worldbank_lfpr", "participation", "SL.TLF.CACT.ZS"),
    worldBank("TH:worldbank_employment_ratio", "employmentRatio", "SL.EMP.TOTL.SP.ZS"),
    worldBank("TH:worldbank_population", "population", "SP.POP.TOTL", "count"),
    worldBank("TH:worldbank_gdp", "gdpGrowth", "NY.GDP.MKTP.KD.ZG"),
  ],
};
const VACANCIES = {
  binding: "SG:mom_job_vacancies",
  indicator: "job_vacancy",
  url: dataset("d_01966fdb498fa7fa2863635e25539693"),
} as const;

/** The publisher lists parents beside their parts. These twelve do not overlap. */
// i18n-exempt: publisher data keys, matched exactly.
export const MAIN_INDUSTRIES: readonly string[] = [
  "manufacturing",
  "construction",
  "wholesale and retail trade",
  "transportation and storage",
  "accommodation and food services",
  "information and communications",
  "financial and insurance services",
  "real estate services",
  "professional services",
  "administrative and support services",
  "community, social and personal services",
  "others",
];

/** A complete import is served for up to 48 hours (Betty-BEE #40), then its figures are hidden. */
export const OFFICIAL_MAX_AGE = 48 * 60 * 60 * 1000;
/** A viewer's clock may run a little behind the exporter's. */
const CLOCK_SKEW = 5 * 60 * 1000;
const PAGE = 100;

export type OfficialFigure = {
  key: string;
  unit: OfficialUnit;
  publisher: Source["publisher"];
  url: string;
  value: number;
  period: string;
  previous: { value: number; period: string } | null;
};
export type OfficialVacancies = {
  period: string;
  url: string;
  industries: { name: string; count: number }[];
};
export type OfficialStatistics =
  | { state: "empty" }
  | { state: "stale" }
  | {
      state: "ready";
      exportedAt: string;
      expiresAt: number;
      figures: OfficialFigure[];
      /** Series this country should have that the import did not supply. */
      missing: string[];
      vacancies: OfficialVacancies | null;
    };

const COLUMNS = [
  "indicator",
  "period",
  "dimensions",
  "value",
  "evidence_eligible",
  "lineage_complete",
  "withholding_reason",
  "legal_status",
  "source_permission",
];
const dimensionSchema = z.object({ industry: z.string().trim().min(1) });

/** "20262Q" and "2026" are the two period forms these publishers use; anything else is refused. */
export function officialPeriod(value: unknown): { year: number; quarter: number | null } | null {
  const match = /^(\d{4})\s*(?:([1-4])Q)?$/.exec(String(value ?? "").trim());
  return match ? { year: Number(match[1]), quarter: match[2] ? Number(match[2]) : null } : null;
}

type Point = {
  period: string;
  order: number;
  /** Null when the figure is not cleared for use or cannot be read. */
  value: number | null;
  industry: string | null;
};

function point(row: BettyRow): Point | null {
  const period = officialPeriod(row.period);
  if (!period) return null;
  const raw = typeof row.value === "string" ? row.value.trim() : "";
  const cleared =
    /^-?\d+(\.\d+)?$/.test(raw) &&
    row.evidence_eligible === true &&
    row.lineage_complete === true &&
    !row.withholding_reason &&
    row.legal_status === "approved" &&
    row.source_permission === "approved";
  let industry: string | null = null;
  try {
    const parsed = dimensionSchema.safeParse(JSON.parse(String(row.dimensions ?? "null")));
    if (parsed.success) industry = parsed.data.industry;
  } catch {
    // A series without a readable breakdown has none to show.
  }
  return {
    period: String(row.period).trim(),
    order: period.year * 10 + (period.quarter ?? 0),
    value: cleared ? Number(raw) : null,
    industry,
  };
}

/** One point per period, newest first. A period reported with two values has none to show. */
function byPeriod(points: readonly Point[]): Point[] {
  const seen = new Map<number, Point>();
  for (const item of points) {
    const known = seen.get(item.order);
    seen.set(item.order, known && known.value !== item.value ? { ...item, value: null } : item);
  }
  return [...seen.values()].sort((a, b) => b.order - a.order);
}

export function buildFigures(
  source: Source,
  rows: readonly BettyRow[],
): { figures: OfficialFigure[]; missing: string[] } {
  const figures: OfficialFigure[] = [];
  const missing: string[] = [];
  for (const series of source.series) {
    const points = rows.filter((row) => row.indicator === series.indicator).map(point);
    // A period that cannot be read might be the newest, so nothing can be called the latest.
    const [latest, previous] = points.includes(null)
      ? byPeriod([])
      : byPeriod(points.filter((item) => item !== null));
    // An older figure never stands in for a newest one that is not cleared.
    if (!latest || latest.value === null) {
      missing.push(series.key);
      continue;
    }
    figures.push({
      key: series.key,
      unit: series.unit,
      publisher: source.publisher,
      url: source.url,
      value: latest.value,
      period: latest.period,
      previous:
        previous && previous.value !== null
          ? { value: previous.value, period: previous.period }
          : null,
    });
  }
  return { figures, missing };
}

/** The latest year only, and only when all twelve main industries are there once each. */
export function buildVacancies(rows: readonly BettyRow[]): OfficialVacancies | null {
  const points = rows.map(point).filter((item) => item !== null);
  if (points.length !== rows.length || points.length === 0) return null;
  const latest = Math.max(...points.map((item) => item.order));
  const industries: OfficialVacancies["industries"] = [];
  for (const { order, industry, value } of points) {
    if (order !== latest || industry === null || !MAIN_INDUSTRIES.includes(industry)) continue;
    if (value === null || !Number.isSafeInteger(value) || value < 0) return null;
    industries.push({ name: industry, count: value });
  }
  if (
    industries.length !== MAIN_INDUSTRIES.length ||
    new Set(industries.map((item) => item.name)).size !== industries.length
  )
    return null;
  return {
    period: points.find((item) => item.order === latest)!.period,
    url: VACANCIES.url,
    industries: industries.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

function readSeries(revision: string, binding: string, indicators: string[]): Promise<BettyRow[]> {
  return readBettyRows("bee_observations", {
    columns: COLUMNS,
    filters: [
      { column: "content_revision", op: "eq", value: revision },
      { column: "binding_key", op: "eq", value: binding },
      { column: "indicator", op: "in", value: indicators },
    ],
    sort: { column: "period", direction: "desc" },
    limit: PAGE,
  });
}

export async function fetchOfficialStatistics(
  country: string,
  now = Date.now(),
): Promise<OfficialStatistics> {
  const sources = OFFICIAL_SOURCES[country];
  if (!sources) return { state: "empty" };
  let pointers: BettyRow[];
  try {
    pointers = await readBettyRows("bee_sync_runs", {
      columns: ["status", "content_revision", "exported_at"],
      filters: [{ column: "sync_id", op: "eq", value: "pointer" }],
      limit: 2,
    });
  } catch (error) {
    // Before the first import the table may not exist, or this viewer may not have it.
    if (error instanceof BettyTableError) return { state: "empty" };
    throw error;
  }
  if (pointers.length === 0) return { state: "empty" };
  const [active] = pointers;
  const revision = String(active!.content_revision ?? "");
  const exportedAt = String(active!.exported_at ?? "");
  const exported = Date.parse(exportedAt);
  if (pointers.length > 1 || active!.status !== "active" || !revision || revision === "none")
    // i18n-exempt: a diagnostic thrown to the caller, never rendered.
    throw new BettyTableError("The BEE import has no single active revision");
  if (
    !Number.isFinite(exported) ||
    exported > now + CLOCK_SKEW ||
    now - exported >= OFFICIAL_MAX_AGE
  )
    return { state: "stale" };
  const [vacancyRows, ...results] = await Promise.all([
    country === "SG" ? readSeries(revision, VACANCIES.binding, [VACANCIES.indicator]) : [],
    ...sources.map((source) =>
      readSeries(
        revision,
        source.binding,
        source.series.map((series) => series.indicator),
      ),
    ),
  ]);
  const built = sources.map((source, index) => buildFigures(source, results[index]!));
  return {
    state: "ready",
    exportedAt,
    expiresAt: exported + OFFICIAL_MAX_AGE,
    figures: built.flatMap((item) => item.figures),
    missing: built.flatMap((item) => item.missing),
    vacancies: buildVacancies(vacancyRows),
  };
}
