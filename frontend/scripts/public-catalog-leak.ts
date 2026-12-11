/**
 * Read a finished `next build` the way a signed-out visitor does (#205).
 *
 * A visitor with no session can fetch every file under `/_next/static`, the HTML of
 * any page that is prerendered, and the RSC payload beside it. None of those may hold
 * a gated message namespace (`betty`). Reading source proves what the code *asks for*;
 * this reads what the build *emitted*, which is what went wrong the first time: the
 * source looked fine and the root layout still sent the catalog.
 *
 * Run `bun run check:public-catalog` after `next build`, or pass a directory.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LOCALES = ["en", "pl", "de", "tr"] as const;

/** Shorter than this and a value is too likely to be a word every page has. */
const MIN_NEEDLE = 16;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function leaves(value: Json, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) leaves(item, out);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) leaves(item, out);
  return out;
}

/** Exact matches that are known to be public elsewhere; keep every exception reasoned. */
export const NEEDLE_EXEMPTIONS: Readonly<Record<string, string>> = {
  Unassigned:
    "The public chat.roomRouting.unassigned label is loaded on every page, so it is not Betty-only copy.",
  "Step {current} of {total}":
    "This progress pattern is shared by Betty, onboarding.progress, and start.administration.stepPosition.",
  "{count, plural, one {# hour} other {# hours}}":
    "This duration format is shared by Betty architecture and workflows.nodeSummaryUnit.hours.",
};

/** Fixed English copy moved from the gated Betty client files in #216 PR1–3. */
const BETTY_SOURCE_COPY_NEEDLES: readonly string[] = [
  "AI First",
  "AI Maturity",
  "AI maturity",
  "AI literacy",
  "AI adoption",
  "Internal + external data",
  "Internal data",
  "External data",
  "Data gaps",
  "Mean confidence",
  "Overall posture",
  "Strengths",
  "Priority gap",
  "What's working",
  "↑ Improving",
  "↓ Declining",
  "→ Steady",
  "Hire urgently",
  "Defend",
  "Monitor",
  "Deprioritize",
  "Unassigned",
  "On GCP mobility",
  "Not on GCP mobility",
  "Programme: {value}",
  "{amount} vs {date}",
  "Diagnostic {count}",
  "Exploration {count}",
  "Coverage review",
  "Headcount mix",
  "Capability coverage",
  "Demand signals",
  "Action mix",
  "Source status",
  "Report chapters",
  "What is the strongest workforce planning signal right now?",
  "No approved signal is available.",
  "Approved insight stream",
  "What action should leadership discuss first?",
  "Use the highest impact workforce signal.",
  "Recommendation stream",
  "Which emerging capability needs action?",
  "Emerging requirements are being tracked.",
  "World Tomorrow requirements",
  "Can this answer be traced?",
  "No provenance path is available.",
  "Why path",
  "Draft ",
];

/** The old browser template emitted this literal segment before interpolating its number. */
const BETTY_INTERNAL_SOURCE_COPY_TEMPLATE_FRAGMENTS: readonly string[] = ["Draft "];

/** Distinctive copy and data strings from the opt-in Betty bootstrap fixture. */
const BETTY_FIXTURE_NEEDLES: readonly string[] = [
  "Fixture insight A: demand outpaces the scoped pipeline",
  "Synthetic evidence line for layout testing.",
  "Synthetic recommended action for layout testing.",
  "Fixture insight B: one capability cluster is thin",
  "Fixture insight C: reskilling window opens next quarter",
  "fixture scope basis",
  "country default scope is applied before other filters",
  "industry cluster mapping preserves raw Industry fields",
  "employee headcount and contingent workforce are split",
  "Pending review",
  "fixture-actor",
  "fixture-a",
  "fixture-b",
  "fixture-c",
];

/** The old bootstrap's interpolated explanation must be absent from tables builds. */
const BETTY_FIXTURE_TEMPLATE_FRAGMENTS: readonly string[] = ["Fixture: "];

export interface Needles {
  /** Texts only a gated namespace holds, which a bundle or payload must not contain. */
  texts: string[];
  /** Short source-copy and fixture needles, matched only as complete quoted literals. */
  quotedTexts: string[];
  /** Source-copy and fixture fragments followed by an interpolation in a template string. */
  templateFragments: string[];
  /** The namespace key as a payload would write it: `"betty":{`. */
  markers: RegExp[];
}

/** Distinctive gated-catalog text, Betty copy and fixture strings, plus namespace keys. */
export function needlesFor(
  catalog: Record<string, Json>,
  gated: readonly string[],
): Needles {
  const texts = new Set<string>();
  const quotedTexts = new Set<string>();
  const templateFragments = new Set<string>();
  for (const name of gated) {
    for (const text of leaves(catalog[name] ?? {})) {
      if (text.length >= MIN_NEEDLE && !NEEDLE_EXEMPTIONS[text]) texts.add(text);
    }
  }
  if (gated.includes("betty")) {
    for (const text of BETTY_SOURCE_COPY_NEEDLES) {
      if (!NEEDLE_EXEMPTIONS[text]) {
        if (text.length < MIN_NEEDLE) quotedTexts.add(text);
        else texts.add(text);
      }
    }
    for (const text of BETTY_INTERNAL_SOURCE_COPY_TEMPLATE_FRAGMENTS) {
      if (!NEEDLE_EXEMPTIONS[text]) templateFragments.add(text);
    }
    for (const text of BETTY_FIXTURE_NEEDLES) {
      if (!NEEDLE_EXEMPTIONS[text]) {
        if (text.length < MIN_NEEDLE) quotedTexts.add(text);
        else texts.add(text);
      }
    }
    for (const text of BETTY_FIXTURE_TEMPLATE_FRAGMENTS) {
      if (!NEEDLE_EXEMPTIONS[text]) templateFragments.add(text);
    }
  }
  return {
    texts: [...texts],
    quotedTexts: [...quotedTexts],
    templateFragments: [...templateFragments],
    // `"betty":{` in a JSON payload, and `\"betty\":{` inside a string of an RSC line.
    markers: gated.map((name) => new RegExp(`\\\\*"${name}\\\\*"\\s*:\\s*\\{`)),
  };
}

/** The ways a bundler or the RSC writer can spell the same text. */
function spellings(text: string): string[] {
  const json = JSON.stringify(text).slice(1, -1);
  const escape = (hex: (digits: string) => string) =>
    json.replace(
      /[\u0080-\uffff]/g,
      (c) => `\\u${hex(c.charCodeAt(0).toString(16).padStart(4, "0"))}`,
    );
  // An RSC line is a JSON string inside a script, so its quotes and backslashes are escaped twice.
  const twice = JSON.stringify(json).slice(1, -1);
  return [...new Set([text, json, twice, escape((h) => h), escape((h) => h.toUpperCase())])];
}

/** A short text as a complete JS literal, including escapes inside an RSC string. */
function quotedSpellings(text: string): string[] {
  const singleContent = text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
  const single = `'${singleContent}'`;
  const template = `\`${text.replace(/\\/g, "\\\\").replace(/`/g, "\\`")}\``;
  const literals = [...spellings(text).map((value) => `"${value}"`), single, template];
  return [
    ...new Set(
      literals.flatMap((literal) => {
        const once = JSON.stringify(literal).slice(1, -1);
        const twice = JSON.stringify(once).slice(1, -1);
        return [literal, once, twice];
      }),
    ),
  ];
}

/** A template prefix immediately followed by an interpolation. */
function templatePrefixSpellings(text: string): string[] {
  const escaped = text.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
  const fragment = "`" + escaped + "${";
  const once = JSON.stringify(fragment).slice(1, -1);
  const twice = JSON.stringify(once).slice(1, -1);
  return [...new Set([fragment, once, twice])];
}

export function leakIn(content: string, needles: Needles): string[] {
  const found: string[] = [];
  for (const marker of needles.markers)
    if (marker.test(content)) found.push(`namespace key ${marker.source}`);
  for (const text of needles.texts) {
    if (spellings(text).some((form) => content.includes(form)))
      found.push(`text of ${text.length} characters`);
  }
  for (const text of needles.quotedTexts) {
    if (quotedSpellings(text).some((form) => content.includes(form)))
      found.push(`text of ${text.length} characters`);
  }
  for (const text of needles.templateFragments) {
    if (templatePrefixSpellings(text).some((form) => content.includes(form)))
      found.push(`text of ${text.length} characters`);
  }
  return found;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

export interface BuildReport {
  /** What was read, so a scan of nothing cannot pass. */
  scanned: { static: number; html: Record<string, number>; rsc: Record<string, number> };
  /** `path: what` for each leak. */
  leaks: string[];
  /** Why the scan itself cannot be trusted. */
  problems: string[];
}

/**
 * Scan a `.next` directory: every file under `static/`, and the prerendered HTML and
 * RSC files of each locale under `server/app/<locale>/`.
 */
export function scanBuild(
  nextDir: string,
  needles: Needles,
  { requirePages = false }: { requirePages?: boolean } = {},
): BuildReport {
  const report: BuildReport = {
    scanned: { static: 0, html: {}, rsc: {} },
    leaks: [],
    problems: [],
  };
  const check = (path: string) => {
    const hits = leakIn(readFileSync(path, "utf8"), needles);
    for (const hit of hits) report.leaks.push(`${relative(nextDir, path)}: ${hit}`);
  };

  const staticFiles = walk(join(nextDir, "static"));
  report.scanned.static = staticFiles.length;
  if (staticFiles.length === 0)
    report.problems.push("no files under static/: not a finished build");
  for (const path of staticFiles) check(path);

  for (const locale of LOCALES) {
    const files = walk(join(nextDir, "server", "app", locale));
    const html = files.filter((path) => path.endsWith(".html"));
    const rsc = files.filter((path) => path.endsWith(".rsc"));
    report.scanned.html[locale] = html.length;
    report.scanned.rsc[locale] = rsc.length;
    // A build that renders every page on request prerenders none, so this cannot be
    // assumed: ask for it (`--require-pages`) once a build is known to have them.
    if (requirePages && html.length === 0)
      report.problems.push(`no prerendered HTML for ${locale}`);
    if (requirePages && rsc.length === 0) report.problems.push(`no RSC payload for ${locale}`);
    for (const path of [...html, ...rsc]) check(path);
  }
  return report;
}

/** True when a directory looks like a finished build rather than a dev cache. */
export function isFinishedBuild(nextDir: string): boolean {
  return existsSync(join(nextDir, "BUILD_ID")) && statSync(join(nextDir, "static")).isDirectory();
}

/* c8 ignore start - the command line wrapper; the scan above is what the tests drive. */
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const nextDir = args[0] ?? ".next";
  const catalog = JSON.parse(readFileSync("messages/en.json", "utf8")) as Record<string, Json>;
  const gated = (args[1] ?? "betty").split(",");
  const requirePages = process.argv.includes("--require-pages");
  const report = scanBuild(
    nextDir,
    needlesFor(catalog, gated),
    { requirePages },
  );
  console.log(JSON.stringify(report.scanned));
  for (const line of [...report.problems, ...report.leaks]) console.error(line);
  process.exit(report.problems.length + report.leaks.length === 0 ? 0 : 1);
}
/* c8 ignore stop */
