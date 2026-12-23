import {
  buildSkillsGapQuadrant,
  isWithheldCount,
  readinessNumber,
  readinessWithheld,
  type ReadinessData,
  type ReadinessRow,
} from "./readiness";
import type { BettyInsight } from "./types";

/** Tab order as in betty-next; a tab whose rows are all missing is not offered. */
export const READINESS_TABS = [
  "capability",
  "readiness",
  "demandSupply",
  "learning",
  "exploration",
  "fde",
] as const;
export type ReadinessTab = (typeof READINESS_TABS)[number];

export const readinessTabSlug = (tab: ReadinessTab) =>
  tab === "demandSupply" ? "demand-supply" : tab;

/** Fields that count people, records or postings: below five they are withheld. */
const COUNT_FIELDS = new Set([
  "mapped_supply",
  "specialist_supply",
  "market_demand",
  "low_signal_count",
  "validated_supply",
  "people_count",
  "people",
  "at_risk_people",
  "enrolment_count",
  "completions",
  "distinct_learners",
  "total_distinct_learners",
]);
const TOP = 8;
const LIST_LIMIT = 12;

/** The value a panel may draw, or null when it is missing, withheld or a count under five. */
export function readinessFigure(row: ReadinessRow, field: string): number | null {
  const value = readinessNumber(row, field);
  return COUNT_FIELDS.has(field) && isWithheldCount(value) ? null : value;
}

/** True when a figure exists but may not be shown, so the page says "withheld" and not "missing". */
export function readinessHidden(row: ReadinessRow, field: string): boolean {
  if (readinessWithheld(row, field)) return true;
  const value = readinessNumber(row, field);
  return value !== null && COUNT_FIELDS.has(field) && isWithheldCount(value);
}

export const readinessText = (row: ReadinessRow, field: string) => String(row.values[field] ?? "");
const isPooled = (row: ReadinessRow) => row.values._pooled === true;
const isOutOfScope = (row: ReadinessRow) => row.values.readiness_scope === "out_of_scope";
const capabilityKey = (row: ReadinessRow) =>
  readinessText(row, "capability_key") || capabilityLabel(row);
export const capabilityLabel = (row: ReadinessRow) => readinessText(row, "skill_name");

const largest = (left: number | null, right: number | null) => (right ?? -1) - (left ?? -1);
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
/** A total with an unknown part is unknown: showing it would let the part be worked out. */
const wholeTotal = (values: (number | null)[]) =>
  values.length && values.every((value) => value !== null) ? total(values as number[]) : null;

/** Tables returns rows in key order, so the import's own order is restored here. */
function rollupRows(data: ReadinessData): ReadinessRow[] {
  return data.slices.dashboard_skills_readiness_rollup
    .filter((row) => !isPooled(row))
    .sort((a, b) => Number(a.values.sort_order ?? 0) - Number(b.values.sort_order ?? 0));
}

/** A capability's totals repeat on its proficiency rows, so each capability is read once. */
function onePerCapability(rows: ReadinessRow[]): ReadinessRow[] {
  return [...new Map(rows.map((row) => [capabilityKey(row), row])).values()];
}

export const proficiencyRows = (data: ReadinessData) =>
  rollupRows(data).filter((row) => !isOutOfScope(row));

export const readinessCapabilities = (data: ReadinessData) =>
  onePerCapability(proficiencyRows(data));

/** The eight capabilities with the most market demand, as every ranked source table shows. */
export function topByDemand(capabilities: ReadinessRow[]): ReadinessRow[] {
  return [...capabilities]
    .sort(
      (a, b) =>
        largest(readinessFigure(a, "market_demand"), readinessFigure(b, "market_demand")) ||
        (readinessFigure(a, "readiness_score") ?? 101) -
          (readinessFigure(b, "readiness_score") ?? 101) ||
        capabilityLabel(a).localeCompare(capabilityLabel(b)),
    )
    .slice(0, TOP);
}

export type CapabilityGap = {
  key: string;
  label: string;
  current: number | null;
  target: number;
  gap: number | null;
  hidden: boolean;
};
export const DEFAULT_TARGET = 70;

/** Capabilities with a target, widest gap first and unscored ones last. */
export function capabilityGaps(capabilities: ReadinessRow[]): CapabilityGap[] {
  return capabilities
    .flatMap((row) => {
      const current = readinessFigure(row, "readiness_score");
      const hidden = readinessHidden(row, "readiness_score");
      const target = readinessFigure(row, "target_readiness_score");
      if (target === null && !hidden) return [];
      return [
        {
          key: row.key,
          label: capabilityLabel(row),
          current,
          target: target ?? DEFAULT_TARGET,
          gap: readinessFigure(row, "gap_to_target"),
          hidden,
        },
      ];
    })
    .sort((a, b) => largest(a.gap, b.gap));
}

export type ReadinessDecisions = {
  executive: "scale" | "focus" | null;
  sponsor: { capability: string; current: number; target: number } | "met" | null;
  actionable: boolean;
  learning: boolean;
};

/** The four hero cards. Each is null or false when no rows support it. */
export function readinessDecisions(data: ReadinessData): ReadinessDecisions {
  const capabilities = readinessCapabilities(data);
  const measured = capabilityGaps(capabilities).filter((gap) => gap.gap !== null);
  const scores = topByDemand(capabilities).flatMap((row) => {
    const score = readinessFigure(row, "readiness_score");
    return score === null ? [] : [score];
  });
  const widest = measured[0];
  return {
    executive: !widest
      ? null
      : Math.round(total(scores) / Math.max(1, scores.length)) >= 90
        ? "scale"
        : "focus",
    sponsor: !widest
      ? null
      : widest.gap! > 0
        ? { capability: widest.label, current: widest.current!, target: widest.target }
        : "met",
    actionable: Boolean(widest),
    learning: data.slices.dashboard_learning_capability_rollup.length > 0,
  };
}

/** Largest difference between a capability's share of demand and its share of supply first. */
export function capabilityComparison(capabilities: ReadinessRow[]) {
  const rows = topByDemand(capabilities).map((row) => ({
    key: row.key,
    label: capabilityLabel(row),
    demand: readinessFigure(row, "market_demand"),
    supply: readinessFigure(row, "mapped_supply"),
    demandHidden: readinessHidden(row, "market_demand"),
    supplyHidden: readinessHidden(row, "mapped_supply"),
    action: readinessText(row, "recommended_action"),
  }));
  const share = (value: number | null, whole: number) =>
    Math.round(((value ?? 0) / Math.max(1, whole)) * 100);
  const demand = total(rows.map((row) => row.demand ?? 0));
  const supply = total(rows.map((row) => row.supply ?? 0));
  const difference = (row: (typeof rows)[number]) =>
    Math.abs(share(row.demand, demand) - share(row.supply, supply));
  return rows.sort((a, b) => difference(b) - difference(a));
}
export type CapabilityComparisonRow = ReturnType<typeof capabilityComparison>[number];

export type DepthTier = "healthy" | "watch" | "risk";

/**
 * How far mapped people cover the demand for the five most wanted capabilities, with the source's
 * tier thresholds. The quadrant has already left out every capability with a withheld count.
 */
export function capabilityDepth(capabilities: ReadinessRow[]) {
  return buildSkillsGapQuadrant(capabilities).displayed.map((point) => {
    const deep = Math.min(100, Math.round((point.supply / point.demand) * 100));
    const tier: DepthTier = deep >= 85 ? "healthy" : deep >= 60 ? "watch" : "risk";
    return { label: point.capability, deep, adequate: 100 - deep, tier };
  });
}

/** Specialists as a share of mapped people. Capabilities without both counts are left out. */
export function specialistShares(capabilities: ReadinessRow[]) {
  const rows = [...capabilities]
    .sort((a, b) =>
      largest(readinessFigure(a, "mapped_supply"), readinessFigure(b, "mapped_supply")),
    )
    .flatMap((row) => {
      const mapped = readinessFigure(row, "mapped_supply");
      const specialists = readinessFigure(row, "specialist_supply");
      return mapped === null || specialists === null
        ? []
        : [{ label: capabilityLabel(row), share: Math.round((specialists / mapped) * 100) }];
    });
  return { rows: rows.slice(0, TOP), of: capabilities.length };
}

/** Country totals and per-capability mapped people. A total with a withheld part is withheld. */
export function peerBenchmark(peers: ReadinessData["peers"], countries: readonly string[]) {
  const byCountry = countries.map((country) => ({
    country,
    rows: onePerCapability(
      (peers[country] ?? []).filter((row) => !isPooled(row) && !isOutOfScope(row)),
    ),
  }));
  const summary = byCountry.map(({ country, rows }) => {
    const sum = (field: string) => wholeTotal(rows.map((row) => readinessFigure(row, field)));
    const mapped = sum("mapped_supply");
    const specialists = sum("specialist_supply");
    return {
      country,
      reported: rows.length > 0,
      mapped,
      depth: sum("ready_depth"),
      specialistShare:
        mapped === null || specialists === null ? null : Math.round((specialists / mapped) * 100),
    };
  });
  const capabilities = new Map<string, { label: string; mapped: Map<string, number> }>();
  for (const { country, rows } of byCountry) {
    for (const row of rows) {
      const entry = capabilities.get(capabilityKey(row)) ?? {
        label: capabilityLabel(row),
        mapped: new Map<string, number>(),
      };
      const mapped = readinessFigure(row, "mapped_supply");
      if (mapped !== null) entry.mapped.set(country, mapped);
      capabilities.set(capabilityKey(row), entry);
    }
  }
  const ranked = [...capabilities.values()].sort(
    (a, b) => total([...b.mapped.values()]) - total([...a.mapped.values()]),
  );
  return {
    summary,
    of: ranked.length,
    leaves: ranked
      .slice(0, TOP)
      .flatMap(({ label, mapped }) =>
        [...mapped].map(([country, value]) => ({ country, label, value })),
      ),
  };
}

export type ReadinessPoint = {
  label: string;
  x: number;
  y: number;
  z: number | null;
  /** The dot's size measure exists but is withheld. */
  sizeHidden?: boolean;
  group: string;
};

/** Evidence age against confidence; dot size is the number of low-signal rows. */
export function evidencePoints(capabilities: ReadinessRow[]): ReadinessPoint[] {
  return capabilities.flatMap((row) => {
    const x = readinessFigure(row, "evidence_freshness_days");
    const y = readinessFigure(row, "evidence_confidence_score");
    return x === null || y === null
      ? []
      : [
          {
            label: capabilityLabel(row),
            x,
            y,
            z: readinessFigure(row, "low_signal_count"),
            sizeHidden: readinessHidden(row, "low_signal_count"),
            group: "",
          },
        ];
  });
}

type RankedRow = { label: string; value: number };
/** Rows of a slice with a visible value, largest first. */
function ranked(rows: ReadinessRow[], field: string, label: (row: ReadinessRow) => string) {
  return rows
    .flatMap((row): (RankedRow & { row: ReadinessRow })[] => {
      const value = readinessFigure(row, field);
      return isPooled(row) || value === null ? [] : [{ label: label(row), value, row }];
    })
    .sort((a, b) => b.value - a.value);
}

/** Career bands, widest ready depth first, with the people behind each when that is visible. */
export function careerBands(data: ReadinessData) {
  return ranked(data.slices.agg_career_level_readiness, "ready_depth", (row) =>
    readinessText(row, "band"),
  ).map(({ label, value, row }) => ({ label, value, people: readinessFigure(row, "people") }));
}

const BREADTH_ORDER = ["1", "2", "3-5", "6-10", "11+"];
export function breadthBuckets(data: ReadinessData): RankedRow[] {
  return ranked(data.slices.agg_skill_breadth, "people", (row) => readinessText(row, "bucket"))
    .filter((row) => BREADTH_ORDER.includes(row.label))
    .sort((a, b) => BREADTH_ORDER.indexOf(a.label) - BREADTH_ORDER.indexOf(b.label));
}

export const adjacencyPairs = (data: ReadinessData): RankedRow[] =>
  ranked(
    data.slices.agg_capability_adjacency,
    "people",
    (row) => `${readinessText(row, "source")} → ${readinessText(row, "target")}`,
  ).slice(0, 30);

/** `at_risk_people` counts every holder of the capability, leavers included, so it is named that. */
export function capabilityHolders(data: ReadinessData) {
  const rows = ranked(data.slices.agg_skills_at_risk, "at_risk_people", (row) =>
    readinessText(row, "capability"),
  );
  return { rows: rows.slice(0, TOP), of: rows.length };
}

/** Evidence types with a visible count. `complete` is false when a part is left out, so no share holds. */
export function evidenceMix(data: ReadinessData): { rows: RankedRow[]; complete: boolean } {
  const source = data.slices.agg_evidence_source_mix;
  const rows = ranked(source, "people", (row) => readinessText(row, "evidence_type"));
  return { rows, complete: rows.length === source.length };
}

export const outOfScopeRows = (data: ReadinessData) =>
  rollupRows(data).filter(isOutOfScope).slice(0, LIST_LIMIT);

const ACRONYMS = new Set(["AI", "BU", "FDE", "FTE", "HR", "IT", "ML", "UX"]);
/** "CLOUD_ENGINEERING" and "out_of_scope" as reader labels; mixed-case text is already one. */
export function readableLabel(value: string): string {
  if (!value.includes("_") && value !== value.toUpperCase() && value !== value.toLowerCase())
    return value;
  return value
    .split("_")
    .filter(Boolean)
    .map((word) =>
      ACRONYMS.has(word.toUpperCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(" ");
}

/** Capability by readiness scope: one row per pair, and pairs with no row stay empty. */
export function scopeMatrix(data: ReadinessData) {
  const rows = rollupRows(data);
  const cells = new Map(
    rows.map((row) => [`${capabilityKey(row)}::${readinessText(row, "readiness_scope")}`, row]),
  );
  return {
    rows: onePerCapability(rows).map((row) => ({
      key: capabilityKey(row),
      label: capabilityLabel(row),
    })),
    columns: [...new Set(rows.map((row) => readinessText(row, "readiness_scope")))].filter(Boolean),
    cell: (capability: string, scope: string) => cells.get(`${capability}::${scope}`),
  };
}

/** Domains the source groups capabilities into by keyword; the page labels this as a heuristic. */
const FLOW_DOMAINS = [
  ["dataAi", /ai|analytics|data|machine|automation|intelligence|model/],
  ["cloudPlatform", /cloud|platform|infrastructure|architecture|devops|engineering/],
  ["riskTrust", /security|risk|compliance|privacy|trust|assurance/],
  ["deliveryChange", /change|agile|product|project|program|scrum|delivery/],
  ["operations", /finance|sap|oracle|workday|salesforce|service|operations|process/],
  ["clientIndustry", /industry|client|market|sales|customer|experience/],
] as const;
export type FlowDomain = (typeof FLOW_DOMAINS)[number][0] | "core";
export const flowDomain = (label: string): FlowDomain =>
  FLOW_DOMAINS.find(([, pattern]) => pattern.test(label.toLowerCase()))?.[0] ?? "core";

export type FlowStage = "domain" | "capability" | "proficiency" | "status" | "action";

/** Domain, capability, proficiency, readiness and action links weighted by visible people. */
export function readinessFlow(
  data: ReadinessData,
  label: (stage: FlowStage, value: string) => string,
) {
  const names: string[] = [];
  const links = new Map<string, { source: number; target: number; value: number }>();
  let withheld = 0;
  const node = (stage: FlowStage, value: string) => {
    const name = label(stage, value);
    if (!names.includes(name)) names.push(name);
    return names.indexOf(name);
  };
  for (const row of proficiencyRows(data)) {
    const people = readinessFigure(row, "people_count");
    if (people === null) {
      withheld += 1;
      continue;
    }
    const capability = capabilityLabel(row);
    const path = [
      node("domain", flowDomain(capability)),
      node("capability", capability),
      node("proficiency", readinessText(row, "proficiency_level")),
      node("status", readinessText(row, "specialisation_status")),
      node("action", readinessText(row, "recommended_action")),
    ];
    path.slice(1).forEach((target, index) => {
      const source = path[index]!;
      const key = `${source}:${target}`;
      const link = links.get(key) ?? { source, target, value: 0 };
      link.value += people;
      links.set(key, link);
    });
  }
  return { nodes: names.map((name) => ({ name })), links: [...links.values()], withheld };
}

const isUnknownCategory = (label: string) =>
  /^(unspecified|unknown|unclassified|n\/a|none|-|—)$|unmapped|not provided/i.test(label.trim());

/** Enrolments per category; those that map to none are stated apart, and withheld ones counted. */
export function learningCoverage(data: ReadinessData) {
  const categories = new Map<string, { row: ReadinessRow; values: (number | null)[] }>();
  for (const row of data.slices.dashboard_learning_capability_rollup.filter(
    (item) => !isPooled(item),
  )) {
    const label = readinessText(row, "capability_category") || "Unclassified";
    const entry = categories.get(label) ?? { row, values: [] };
    entry.values.push(readinessFigure(row, "enrolment_count"));
    categories.set(label, entry);
  }
  const rows = [...categories].map(([label, { row, values }]) => ({
    label,
    enrolments: wholeTotal(values),
    confidence: readinessText(row, "capability_confidence").toLowerCase(),
    review:
      readinessText(row, "classification_status") || readinessText(row, "capability_review_status"),
  }));
  const known = rows
    .filter((row) => !isUnknownCategory(row.label))
    .sort((a, b) => largest(a.enrolments, b.enrolments));
  const unmapped = rows.filter((row) => isUnknownCategory(row.label));
  const reviews = known.slice(0, 10).flatMap((row) => (row.review ? [row.review] : []));
  const usualReview = [...new Set(reviews)].sort(
    (a, b) => reviews.filter((r) => r === b).length - reviews.filter((r) => r === a).length,
  )[0];
  return {
    categories: known,
    /** Null when a part is withheld or missing: the rest alone would understate it. */
    unmapped: unmapped.length ? wholeTotal(unmapped.map((row) => row.enrolments)) : 0,
    withheld: known.filter((row) => row.enrolments === null).length,
    usualReview: usualReview ?? null,
  };
}

export type LearningDay = {
  date: string;
  completions: number;
  learners: number | null;
  hours: number | null;
};
export type LearningGrain = "day" | "week" | "month";

/** Days with a visible count. `partial` says that some days are withheld, so sums leave them out. */
export function learningDays(rows: ReadinessRow[]): { days: LearningDay[]; partial: boolean } {
  const days = rows.flatMap((row) => {
    const date = readinessText(row, "completion_day");
    const completions = readinessFigure(row, "completions");
    return isPooled(row) || completions === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ? []
      : [
          {
            date,
            completions,
            learners: readinessFigure(row, "distinct_learners"),
            hours: readinessFigure(row, "total_hours"),
          },
        ];
  });
  return {
    days: days.sort((a, b) => a.date.localeCompare(b.date)),
    partial: days.length < rows.length,
  };
}

function periodStart(date: string, grain: LearningGrain): string {
  if (grain === "day") return date;
  if (grain === "month") return date.slice(0, 7);
  const monday = new Date(`${date}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

/** Completions and hours add up over a period; distinct learners do not, so they stay unknown. */
export function learningPeriods(days: LearningDay[], grain: LearningGrain): LearningDay[] {
  const periods = new Map<string, LearningDay>();
  for (const day of days) {
    const date = periodStart(day.date, grain);
    const period = periods.get(date);
    periods.set(
      date,
      period
        ? {
            date,
            completions: period.completions + day.completions,
            learners: null,
            hours: wholeTotal([period.hours, day.hours]),
          }
        : { ...day, date, learners: grain === "day" ? day.learners : null },
    );
  }
  return [...periods.values()];
}

/** The first four insights, and whether a person still has to review each. */
export function validationCheckpoints(insights: readonly BettyInsight[]) {
  return insights.slice(0, 4).map((insight) => ({
    headline: insight.headline,
    state: insight.reviewState,
    validated: /^(approved|validated)\b/i.test(insight.reviewState),
  }));
}
