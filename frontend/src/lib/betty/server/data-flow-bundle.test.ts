import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import pl from "../../../../messages/pl.json";
import tr from "../../../../messages/tr.json";
import {
  HELD_CLIENT_NAME,
  INFRASTRUCTURE_PRODUCTS,
  INFRASTRUCTURE_WORDS,
} from "@/lib/betty/copy-orgs";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { locales, type Locale } from "@/lib/locales";
import { withEnglishUnderneath, type Messages } from "@/lib/merge-messages";
import { ARCH_EDGES, ARCH_NODES } from "@/components/betty/data-flow/architecture-model";
import { ARRIVAL_LABEL } from "@/components/betty/data-flow/business-catalog";
import { TOUR_STEPS } from "@/components/betty/data-flow/three-tour-steps";
import { keyWords, leakyMessagePaths, scanClientClosure } from "./data-flow-guards";

// The technical view names real script files, database tables and API loaders, and the page must
// not name the products it runs on. Those labels and notes live in ./data-flow-technical.json and
// the script patterns in ./data-flow-catalog.ts, imported only by the server loader, which attaches
// them to the page only when BETTY_DATA_FLOW_TECHNICAL is true. These tests keep them out of what
// the browser receives: every locale's message catalog, as src/i18n.ts builds it, and every file a
// client component can load.

const graph = graphData as DataFlowGraph;
const SRC = resolve(__dirname, "../../..");

const bundles: Record<Locale, Messages> = { en, de, pl, tr } as Record<Locale, Messages>;
/** What the browser gets for a locale: its catalog over English, exactly as src/i18n.ts builds it. */
const received = locales.map((locale) => ({
  locale,
  catalog: withEnglishUnderneath(en as Messages, bundles[locale]),
}));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scriptNames = [
  ...new Set([
    ...graph.writers.map((w) => basename(w.file)),
    ...graph.loaders.map((l) => basename(l.file)),
    ...graph.modules.flatMap((m) => m.components.map((c) => basename(c.file))),
  ]),
];
const tableNames = graph.tables.map((t) => t.name).filter((name) => name.includes("_"));
const SCRIPT_NAME = new RegExp(scriptNames.map(escape).join("|"));
const inTextTables = new RegExp(
  `(^|[^A-Za-z0-9_])(${tableNames.map(escape).join("|")})($|[^A-Za-z0-9_])`,
);
const QUOTED_TABLE = new RegExp(`["'\`](${tableNames.map(escape).join("|")})["'\`]`);
const PATH_LIKE =
  /(^|[\s(])(scripts|src|lib|app|components|db|migrations|ingestion|intake)\/[\w./-]+|\/api\/|\b[\w-]+\.(tsx?|jsx?|mjs|cjs|py|sql|json|sh|yml|yaml)\b/;
const QUOTED_PRODUCT_ID =
  /["'`](aws|amazon|s3|ec2|bedrock|rds|alb|elb|sqs|elasticache|cloudwatch|postgres|pgvector|pgbouncer|docker|redis|notion|cloudflare|traefik|coolify|ovh|github|claude|anthropic|azure)[A-Za-z0-9_-]*["'`]/i;

describe("the message catalogs the browser receives", () => {
  it("covers every locale, merged over English as the app does", () => {
    expect(received.map((r) => r.locale).sort()).toEqual([...locales].sort());
    for (const { catalog } of received)
      expect(
        leakyMessagePaths(catalog, { under: ["betty", "dataFlow"], value: /\S/ }).length,
      ).toBeGreaterThan(300);
  });

  it("hold the held client name in no key or value of any namespace the browser receives, in any locale", () => {
    // Whole catalog, not just the release notes and the data-flow copy: the browser gets all of it.
    for (const { locale, catalog } of received)
      expect(
        leakyMessagePaths(catalog, { value: HELD_CLIENT_NAME, key: HELD_CLIENT_NAME }),
        locale,
      ).toEqual([]);
  });

  it("name no infrastructure product in the data-flow keys or values, in any locale", () => {
    for (const { locale, catalog } of received)
      expect(
        leakyMessagePaths(catalog, {
          under: ["betty", "dataFlow"],
          value: INFRASTRUCTURE_PRODUCTS,
          keyWord: INFRASTRUCTURE_WORDS,
        }),
        locale,
      ).toEqual([]);
  });

  it("hold no runtime id, hostname, cloud vendor, table or writer path under betty.*, in any locale", () => {
    const CLOUD_VENDOR = /\b(aws|amazon|azure|gcp|google cloud|cloudflare|hetzner|ovh|coolify|traefik)\b/i;
    const HOSTNAME = /\b[a-z0-9-]+\.(t3\.group|openbot\.site|internal|local)\b|https?:\/\//i;
    for (const { locale, catalog } of received) {
      const betty = { under: ["betty"] };
      // Known exception, pending Lead's decision: the admin settings page labels its API routes
      // (/api/admin/...). Remove the labels or add a rule for them; do not grow this list silently.
      const ADMIN_ROUTE_LABELS = /^betty\.settings\.admin\.endpoints\./;
      const notExcepted = (hits: string[]) => hits.filter((h) => !ADMIN_ROUTE_LABELS.test(h));
      for (const value of [INFRASTRUCTURE_PRODUCTS, CLOUD_VENDOR, HOSTNAME, PATH_LIKE, SCRIPT_NAME, inTextTables])
        expect(notExcepted(leakyMessagePaths(catalog, { ...betty, value })), locale).toEqual([]);
      expect(notExcepted(leakyMessagePaths(catalog, { ...betty, keyWord: INFRASTRUCTURE_WORDS })), locale).toEqual([]);
    }
  });

  it("hold no script, loader or component file name anywhere, in keys or values", () => {
    expect(scriptNames.length).toBeGreaterThan(100);
    for (const { locale, catalog } of received)
      expect(leakyMessagePaths(catalog, { value: SCRIPT_NAME, key: SCRIPT_NAME }), locale).toEqual(
        [],
      );
  });

  it("hold no database table name in the data-flow keys or values, in any locale", () => {
    expect(tableNames.length).toBeGreaterThan(50);
    const asWord = new RegExp(`^(${tableNames.map(escape).join("|")})$`);
    const inText = new RegExp(
      `(^|[^A-Za-z0-9_])(${tableNames.map(escape).join("|")})($|[^A-Za-z0-9_])`,
    );
    for (const { locale, catalog } of received) {
      const rules = { under: ["betty", "dataFlow"], value: inText };
      expect(leakyMessagePaths(catalog, rules), locale).toEqual([]);
      // A key is one word per camelCase part, so a snake_case table name is tried whole.
      const whole = leakyMessagePaths(catalog, { under: ["betty", "dataFlow"], key: asWord });
      expect(whole, locale).toEqual([]);
    }
  });

  it("have no data-flow value that looks like a path or a file name, in any locale", () => {
    for (const { locale, catalog } of received)
      expect(
        leakyMessagePaths(catalog, { under: ["betty", "dataFlow"], value: PATH_LIKE }),
        locale,
      ).toEqual([]);
  });

  it("have no technical node label namespace or table notes in English", () => {
    for (const { catalog } of received) {
      const dataFlow = (catalog.betty as Messages).dataFlow as Messages;
      expect(dataFlow).not.toHaveProperty("technicalNodes");
      for (const topic of Object.values(dataFlow.topics as Messages))
        expect(topic).not.toHaveProperty("tables");
    }
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const dataFlowDir = join(SRC, "components/betty/data-flow");
const clientEntries = walk(dataFlowDir).filter(
  (file) =>
    /\.tsx?$/.test(file) &&
    !/\.test\.tsx?$/.test(file) &&
    /^["']use client["']/.test(readFileSync(file, "utf8")),
);
const SERVER_ONLY = ["lib/betty/server/", "lib/betty/data-flow-graph.json"];

describe("the client component graph of the data-flow page", () => {
  const report = scanClientClosure(clientEntries, {
    srcRoot: SRC,
    serverOnly: SERVER_ONLY,
    forbidden: [SCRIPT_NAME, QUOTED_TABLE, QUOTED_PRODUCT_ID],
    // The locale catalogs themselves, which the tests above scan for every locale.
    allowComputed: [{ file: "i18n.ts", arg: "`../messages/${locale}.json`" }],
  });

  it("finds the client components and what they import, shared directories included", () => {
    expect(clientEntries.map((f) => f.slice(SRC.length + 1))).toContain(
      "components/betty/data-flow/data-flow-views.tsx",
    );
    expect(report.files).toContain("components/betty/data-flow/business-catalog.ts");
    expect(report.files).toContain("components/ui/button.tsx");
  });

  it("never loads the server loader, the technical copy, the script catalog or the graph", () => {
    expect(report.serverImports).toEqual([]);
  });

  it("has no import(...) it cannot follow, apart from the locale catalogs", () => {
    expect(report.computedImports).toEqual([]);
    // The only allowed computed import is the locale catalog; the merged i18n.ts may not reach it.
    for (const used of report.allowedUsed)
      expect(used).toBe("i18n.ts: import(`../messages/${locale}.json`)");
  });

  it("holds no script file name, table name or product identifier in any file it can load", () => {
    expect(report.textHits).toEqual([]);
  });
});

describe("the identifiers the page sends to the browser", () => {
  const vendorWords = (ids: string[]) =>
    ids.filter((id) => keyWords(id).some((word) => INFRASTRUCTURE_WORDS.test(word)));
  const sceneKeys = [
    ...readFileSync(join(dataFlowDir, "three-tour-scene.ts"), "utf8").matchAll(
      /\bkey:\s*"([^"]+)"/g,
    ),
  ].map((m) => m[1]!);

  it("name no vendor in an architecture node or link", () => {
    expect(ARCH_NODES.length).toBeGreaterThan(30);
    expect(vendorWords(ARCH_NODES.map((node) => node.id))).toEqual([]);
    expect(vendorWords(ARCH_EDGES.flat())).toEqual([]);
  });

  it("name no vendor in an arrival route, a tour step or a 3D label key", () => {
    expect(vendorWords([...Object.keys(ARRIVAL_LABEL), ...Object.values(ARRIVAL_LABEL)])).toEqual(
      [],
    );
    expect(vendorWords(TOUR_STEPS.map((step) => step.id))).toEqual([]);
    expect(sceneKeys.length).toBeGreaterThan(10);
    expect(vendorWords(sceneKeys)).toEqual([]);
  });

  it("are the keys the English copy is filed under", () => {
    const dataFlow = (en as Messages).betty as Messages;
    const df = dataFlow.dataFlow as Messages;
    const nodes = Object.keys((df.architecture as Messages).nodes as Messages);
    expect(nodes.sort()).toEqual(ARCH_NODES.map((node) => node.id).sort());
    for (const key of sceneKeys) expect((df.tour as Messages).labels).toHaveProperty(key);
  });
});
