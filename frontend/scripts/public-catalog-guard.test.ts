import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  PUBLIC_ROUTE_NAMESPACES,
  ROOT_NAMESPACES,
  GATED_NAMESPACES,
} from "../src/lib/client-messages";
import {
  GATED_LOADERS,
  loadersBeforeGate,
  factsOf,
  gatedTextInSource,
  reachableNamespaces,
  scanBrowserClosure,
  sourceFiles,
  wholeCatalogProviders,
  type Rules,
} from "./public-catalog-guard";
import {
  LOCALES,
  NEEDLE_EXEMPTIONS,
  isFinishedBuild,
  leakIn,
  needlesFor,
  scanBuild,
} from "./public-catalog-leak";

/**
 * That a signed-out visitor is not sent the gated catalog (#205).
 *
 * Two holes: the root layout gave every page the whole catalog, and browser code
 * imported `@/i18n`, which imports `messages/en.json`, so a public script held it too.
 * A guard that passes on clean code proves nothing, so each check here has a case that
 * must fail beside the case that must pass, built on a small fixture tree. The last
 * block runs the same checks over the real source, and over a real `.next` when one
 * exists (see `isFinishedBuild`).
 */

const scratch = mkdtempSync(join(tmpdir(), "public-catalog-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let counter = 0;
/** A source tree under a fresh directory: `{ "a.tsx": "..." }` -> its `src` root and files. */
function tree(files: Record<string, string>) {
  const root = join(scratch, `t${counter++}`, "src");
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

const rulesFor = (srcRoot: string, extra: Partial<Rules> = {}): Rules => ({
  srcRoot,
  forbiddenFiles: ["i18n.ts"],
  forbiddenSpecifiers: [/^next-intl\/server$/, /(^|\/)messages\/[^/]+\.json$/],
  ...extra,
});

const CLIENT = '"use client";\n';
const I18N =
  'import en from "../messages/en.json";\nexport const locales = ["en"];\nexport default en;\n';

function scan(files: Record<string, string>, extra: Partial<Rules> = {}) {
  const root = tree({ "i18n.ts": I18N, ...files });
  return scanBrowserClosure(sourceFiles(root), rulesFor(root, extra));
}

describe("browser code must not reach the catalog (#205)", () => {
  const bad: Record<string, Record<string, string>> = {
    "a client file imports it with an inline type only (a bundler may keep the import)": {
      "c.tsx": `${CLIENT}import { type locales } from "@/i18n";\nexport type C = typeof locales;`,
    },
    "a client file imports @/i18n": {
      "c.tsx": `${CLIENT}import { locales } from "@/i18n";\nexport const C = () => locales;`,
    },
    "a client file imports it by a relative path": {
      "components/c.tsx": `${CLIENT}import { locales } from "../i18n";\nexport const C = () => locales;`,
    },
    "a client file reaches it through a helper": {
      "c.tsx": `${CLIENT}import { x } from "@/lib/x";\nexport const C = () => x;`,
      "lib/x.ts": 'import { locales } from "@/i18n";\nexport const x = locales;',
    },
    "a client file reaches it through a barrel that re-exports everything": {
      "c.tsx": `${CLIENT}import { y } from "@/lib";\nexport const C = () => y;`,
      "lib/index.ts": 'export * from "./y";',
      "lib/y.ts": 'import { locales } from "@/i18n";\nexport const y = locales;',
    },
    "a client file reaches it through a named re-export": {
      "c.tsx": `${CLIENT}import { y } from "@/lib/barrel";\nexport const C = () => y;`,
      "lib/barrel.ts": 'export { y } from "./y";',
      "lib/y.ts": 'import { locales } from "@/i18n";\nexport const y = locales;',
    },
    "a client file reaches it through require()": {
      "c.tsx": `${CLIENT}export const C = () => require("@/i18n");`,
    },
    "a client file reaches it through import()": {
      "c.tsx": `${CLIENT}export const load = () => import("@/i18n");`,
    },
    "a server component a client file imports reaches it": {
      "c.tsx": `${CLIENT}import { S } from "@/s";\nexport const C = S;`,
      "s.tsx": 'import { locales } from "@/i18n";\nexport const S = () => locales;',
    },
    "a client file imports next-intl/server": {
      "c.tsx": `${CLIENT}import { getMessages } from "next-intl/server";\nexport const C = getMessages;`,
    },
    "a client file imports a catalog file": {
      "c.tsx": `${CLIENT}import en from "../messages/en.json";\nexport const C = en;`,
    },
  };

  for (const [name, files] of Object.entries(bad)) {
    it(`fails when ${name}`, () => {
      expect(scan(files).violations.length).toBeGreaterThan(0);
    });
  }

  it("names the whole chain, so a reviewer sees which import to cut", () => {
    const { violations } = scan(bad["a client file reaches it through a helper"] ?? {});
    expect(violations).toEqual(["c.tsx -> lib/x.ts -> i18n.ts"]);
  });

  const clean: Record<string, Record<string, string>> = {
    "a client file takes locales from @/lib/locales": {
      "c.tsx": `${CLIENT}import { locales } from "@/lib/locales";\nexport const C = () => locales;`,
      "lib/locales.ts": 'export const locales = ["en"];',
    },
    "only server code imports @/i18n": {
      "c.tsx": `${CLIENT}export const C = () => null;`,
      "server.ts": 'import { locales } from "@/i18n";\nexport const s = locales;',
    },
    "a client file only names @/i18n as a type": {
      "c.tsx": `${CLIENT}import type { locales } from "@/i18n";\nexport type C = typeof locales;`,
    },
    "a client file reaches nothing it should not": {
      "c.tsx": `${CLIENT}import { x } from "@/lib/x";\nexport const C = () => x;`,
      "lib/x.ts": "export const x = 1;",
    },
  };

  for (const [name, files] of Object.entries(clean)) {
    it(`passes when ${name}`, () => {
      const report = scan(files);
      expect(report.violations).toEqual([]);
      expect(report.computedImports).toEqual([]);
    });
  }

  it("fails on an import() whose path is computed, which a scan cannot follow", () => {
    const files = { "c.tsx": `${CLIENT}export const load = (n: string) => import(\`./\${n}\`);` };
    expect(scan(files).computedImports).toHaveLength(1);
  });

  it("accepts a computed import() somebody has vouched for, by file and argument", () => {
    const files = { "c.tsx": `${CLIENT}export const load = (n: string) => import(\`./\${n}\`);` };
    const report = scan(files, { allowComputed: [{ file: "c.tsx", arg: "`./${n}`" }] });
    expect(report.computedImports).toEqual([]);
  });

  it("does not take a vouched import() for a different file's", () => {
    const files = { "c.tsx": `${CLIENT}export const load = (n: string) => import(\`./\${n}\`);` };
    const report = scan(files, { allowComputed: [{ file: "d.tsx", arg: "`./${n}`" }] });
    expect(report.computedImports).toHaveLength(1);
  });
});

describe("reading imports and translators", () => {
  it("reads every import form and what each takes", () => {
    const facts = factsOf(
      [
        'import a, { b as c, type D } from "./one";',
        'import * as e from "./two";',
        'import "./three";',
        'import type { F } from "./four";',
        'export { g } from "./five";',
        'export * from "./six";',
        'export type { H } from "./seven";',
        'const r = require("./eight"); const l = import("./nine"); void [r, l];',
      ].join("\n"),
    );
    expect(facts.specifiers).toEqual([
      "./one",
      "./two",
      "./three",
      "./five",
      "./six",
      "./eight",
      "./nine",
    ]);
    expect(facts.edges[0]?.names).toEqual(["default", "b"]);
    expect(facts.edges[1]?.names).toBeNull();
    expect(facts.edges[3]).toMatchObject({ reexport: true, names: ["g"] });
  });

  it("reads the namespace each translator is opened with, first segment only", () => {
    const facts = factsOf(
      'const a = useTranslations("pages.auth");\nconst b = await getTranslations({ namespace: "chat.tools" });\nconst c = useTranslations();',
    );
    expect(facts.namespaces).toEqual(["chat", "pages"]);
    expect(facts.unscoped).toBe(true);
  });

  it("sees a top-level use client directive and nothing else for one", () => {
    expect(factsOf('"use client";\nexport {};').useClient).toBe(true);
    expect(factsOf('export const a = "use client";').useClient).toBe(false);
  });
});

describe("namespaces a page can read", () => {
  it("follows only the names a barrel is asked for", () => {
    const root = tree({
      "page.tsx": 'import { A } from "@/ui";\nconst t = useTranslations("pages"); void [A, t];',
      "ui/index.ts": 'export { A } from "./a";\nexport { B } from "./b";',
      "ui/a.tsx": 'const t = useTranslations("a"); export const A = t;',
      "ui/b.tsx": 'const t = useTranslations("b"); export const B = t;',
    });
    const report = reachableNamespaces([join(root, "page.tsx")], root);
    expect([...report.namespaces.keys()]).toEqual(["a", "pages"]);
  });

  it("takes every name of a namespace import or export *", () => {
    const root = tree({
      "page.tsx": 'import * as ui from "@/ui";\nvoid ui;',
      "ui/index.ts": 'export { A } from "./a";\nexport * from "./b";',
      "ui/a.tsx": 'const t = useTranslations("a"); export const A = t;',
      "ui/b.tsx": 'const t = useTranslations("b"); export const B = t;',
    });
    const report = reachableNamespaces([join(root, "page.tsx")], root);
    expect([...report.namespaces.keys()]).toEqual(["a", "b"]);
  });

  it("reports a translator with no namespace, which it cannot trace", () => {
    const root = tree({ "page.tsx": "const t = useTranslations(); void t;" });
    expect(reachableNamespaces([join(root, "page.tsx")], root).unscoped).toEqual(["page.tsx"]);
  });
});

describe("a provider that would send the whole catalog", () => {
  const bad = {
    "has no messages prop": "const a = <NextIntlClientProvider><p /></NextIntlClientProvider>;",
    "is given getMessages()": "const a = <NextIntlClientProvider messages={getMessages()} />;",
    "is given await getMessages()":
      "const a = <NextIntlClientProvider messages={await getMessages()} />;",
  };
  for (const [name, text] of Object.entries(bad)) {
    it(`reports a provider that ${name}`, () => {
      expect(wholeCatalogProviders(text)).toHaveLength(1);
    });
  }
  it("passes a provider given a chosen subset", () => {
    expect(
      wholeCatalogProviders(
        "const a = <NextIntlClientProvider messages={messages}><p /></NextIntlClientProvider>;",
      ),
    ).toEqual([]);
  });
  it("ignores other elements", () => {
    expect(wholeCatalogProviders("const a = <Providers><p /></Providers>;")).toEqual([]);
  });
});

/* ---------------------------------------------------------------- the build */

const TEST_ONLY_SHARED_COPY = "Skip to the main content of the page";
const TEST_ONLY_EXECUTIVE_LABEL = "Executive Summary";
const TEST_FIXTURE_NEEDLE_EXEMPTIONS: Readonly<Record<string, string>> = {
  [TEST_ONLY_SHARED_COPY]:
    "Fixture-only duplicate of common.skip; absent from production messages/en.json.",
  [TEST_ONLY_EXECUTIVE_LABEL]:
    "Fixture-only public-shell duplicate for this guard case; production Betty label remains gated.",
};

const BETTY = {
  title: "Pipeline of the quarter and how it was built",
  note: "Everything the operator wrote about the migration plan",
  unicode: "Zażółć gęślą jaźń: raport miesięczny dla zespołu",
  short: "Save",
  sharedWithCommon: TEST_ONLY_SHARED_COPY,
};
const CATALOG = {
  common: { save: "Save", skip: TEST_ONLY_SHARED_COPY },
  betty: BETTY,
};

function fixtureNeedlesFor(
  catalog: Parameters<typeof needlesFor>[0],
  gated: Parameters<typeof needlesFor>[1],
) {
  const catalogNeedles = needlesFor(catalog, gated);
  return {
    ...catalogNeedles,
    texts: catalogNeedles.texts.filter((text) => !TEST_FIXTURE_NEEDLE_EXEMPTIONS[text]),
  };
}

const needles = fixtureNeedlesFor(CATALOG, ["betty"]);

function build(overrides: Record<string, string> = {}) {
  const dir = join(scratch, `b${counter++}`, ".next");
  const files: Record<string, string> = {
    "static/chunks/main.js": 'self.x=JSON.parse(\'{"common":{"save":"Save"}}\');',
    "static/css/app.css": "body{margin:0}",
    ...Object.fromEntries(
      LOCALES.flatMap((locale) => [
        [`server/app/${locale}/login.html`, `<html>${locale} sign in</html>`],
        [`server/app/${locale}/login.rsc`, `0:{"common":{"save":"Save"}}`],
      ]),
    ),
    ...overrides,
  };
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return dir;
}

describe("gated text written into source", () => {
  const sentences = [
    "The planning view withholds counts under five.",
    "Read the source fields and coverage.",
  ];

  const bad: Record<string, string> = {
    "a string literal": `export const a = "The planning view withholds counts under five.";`,
    "a template literal": "export const a = `The planning view withholds counts under five.`;",
    "the head of a template with a hole":
      "export const a = `The planning view withholds counts under five. ${x}`;",
    "the tail of a template": "export const a = `${x} Read the source fields and coverage.`;",
    "JSX text": `export const A = () => <p>The planning view withholds counts under five.</p>;`,
    "JSX text wrapped over lines": `export const A = () => (\n  <p>\n    The planning view withholds\n    counts under five.\n  </p>\n);`,
    "a sentence inside a longer one": `export const a = "Note: The planning view withholds counts under five. Always.";`,
  };
  for (const [name, text] of Object.entries(bad)) {
    it(`finds ${name}`, () => {
      expect(gatedTextInSource(text, "a.tsx", sentences)).toHaveLength(1);
    });
  }

  const clean: Record<string, string> = {
    "a comment": `// The planning view withholds counts under five.\nexport const a = 1;`,
    "a short label": `export const a = "Medium";`,
    "text the catalog does not hold": `export const a = "A sentence nobody wrote in the catalog.";`,
    "a message key": `export const a = "planning.withheld";`,
  };
  for (const [name, text] of Object.entries(clean)) {
    it(`passes ${name}`, () => {
      expect(gatedTextInSource(text, "a.ts", sentences)).toEqual([]);
    });
  }

  const said = "// gated-text-exempt: a plain tab label the shell nav also uses";
  const exempt: Record<string, string> = {
    "on the line above": `${said}\nexport const a = "The planning view withholds counts under five.";`,
    "on the same line": `export const a = "The planning view withholds counts under five."; ${said}`,
  };
  for (const [name, text] of Object.entries(exempt)) {
    it(`lets a stated reason ${name} stand`, () => {
      expect(gatedTextInSource(text, "a.ts", sentences)).toEqual([]);
    });
  }

  const unsaid: Record<string, string> = {
    "with no reason": `// gated-text-exempt:\nexport const a = "The planning view withholds counts under five.";`,
    "with a one-word reason": `// gated-text-exempt: ok\nexport const a = "The planning view withholds counts under five.";`,
    "with a two-word reason": `// gated-text-exempt: plain label\nexport const a = "The planning view withholds counts under five.";`,
    "with a placeholder reason": `// gated-text-exempt: TODO fill this in later\nexport const a = "The planning view withholds counts under five.";`,
    "with a reason that only says reason": `// gated-text-exempt: reason goes here\nexport const a = "The planning view withholds counts under five.";`,
    "with filler characters": `// gated-text-exempt: xxxxxxxxxxxx yy zz\nexport const a = "The planning view withholds counts under five.";`,
    "two lines away": `// gated-text-exempt: a plain tab label the shell nav also uses\n\nexport const a = "The planning view withholds counts under five.";`,
  };
  for (const [name, text] of Object.entries(unsaid)) {
    it(`does not let an exemption ${name} stand`, () => {
      expect(gatedTextInSource(text, "a.ts", sentences)).toHaveLength(1);
    });
  }

  it("reports the line, so the cause is findable", () => {
    expect(
      gatedTextInSource(
        `const x = 1;\nconst y = "The planning view withholds counts under five.";`,
        "a.ts",
        sentences,
      ),
    ).toEqual(["line 2: text of 46 characters"]);
  });
});

describe("a finished build holds no gated text", () => {
  it("passes a clean build and says what it read", () => {
    const report = scanBuild(build(), needles);
    expect(report.leaks).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(report.scanned.static).toBe(2);
    expect(report.scanned.html).toEqual({ en: 1, pl: 1, de: 1, tr: 1 });
    expect(report.scanned.rsc).toEqual({ en: 1, pl: 1, de: 1, tr: 1 });
  });

  it("keeps distinctive catalog sentences and fixture strings as needles", () => {
    expect(needles.texts).toEqual(expect.arrayContaining([BETTY.note, BETTY.title, BETTY.unicode]));
    expect(needles.texts).toContain("Synthetic evidence line for layout testing.");
  });

  const leaks: Record<string, Record<string, string>> = {
    "a static script holds a sentence": {
      "static/chunks/leak.js": `var a="${BETTY.title}";`,
    },
    "a static file in a nested folder holds one": {
      "static/media/deep/er/data.json": `{"x":"${BETTY.note}"}`,
    },
    "a static source map holds one": {
      "static/chunks/main.js.map": `{"sourcesContent":["${BETTY.title}"]}`,
    },
    "a script holds the namespace key": {
      "static/chunks/catalog.js": 'JSON.parse(\'{"betty":{"a":1}}\')',
    },
    "a script holds a sentence as unicode escapes": {
      "static/chunks/u.js": `var a=${JSON.stringify(BETTY.unicode).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)};`,
    },
    "the English HTML holds a sentence": {
      "server/app/en/login.html": `<html>${BETTY.title}</html>`,
    },
    "the Polish HTML holds one": {
      "server/app/pl/login.html": `<html>${BETTY.note}</html>`,
    },
    "the German RSC payload holds the namespace key": {
      "server/app/de/login.rsc": '0:{"betty":{"a":"b"}}',
    },
    "the Turkish HTML holds the namespace key inside a script string": {
      "server/app/tr/login.html":
        '<script>self.__next_f.push([1,"{\\"betty\\":{\\"a\\":1}}"])</script>',
    },
  };
  for (const [name, files] of Object.entries(leaks)) {
    it(`fails when ${name}`, () => {
      expect(scanBuild(build(files), needles).leaks.length).toBeGreaterThan(0);
    });
  }

  it("finds a sentence with quotes in it after an RSC line has escaped it twice", () => {
    const sentence = 'He said "quoted text here" to the team';
    const quoted = needlesFor({ betty: { q: sentence } }, ["betty"]);
    const line = `self.__next_f.push([1,${JSON.stringify(JSON.stringify(sentence))}])`;
    expect(scanBuild(build({ "server/app/en/login.html": line }), quoted).leaks).toHaveLength(1);
  });

  it("exempts only documented shared labels and still finds a sentence beside them", () => {
    expect(TEST_FIXTURE_NEEDLE_EXEMPTIONS[CATALOG.common.skip]).toContain("common.skip");
    expect(NEEDLE_EXEMPTIONS[CATALOG.common.skip]).toBeUndefined();
    expect(TEST_FIXTURE_NEEDLE_EXEMPTIONS[TEST_ONLY_EXECUTIVE_LABEL]).toContain("Fixture-only");
    expect(NEEDLE_EXEMPTIONS[TEST_ONLY_EXECUTIVE_LABEL]).toBeUndefined();
    const labelCatalog = {
      betty: {
        tab: TEST_ONLY_EXECUTIVE_LABEL,
        note: "A sentence only this namespace holds",
      },
    };
    expect(needlesFor(labelCatalog, ["betty"]).texts).toContain(TEST_ONLY_EXECUTIVE_LABEL);
    const labelled = fixtureNeedlesFor(labelCatalog, ["betty"]);
    const clean = build({
      "static/chunks/a.js": `var a=${JSON.stringify(TEST_ONLY_EXECUTIVE_LABEL)};`,
    });
    expect(scanBuild(clean, labelled).leaks).toEqual([]);
    const leaky = build({ "static/chunks/a.js": 'var a="A sentence only this namespace holds";' });
    expect(scanBuild(leaky, labelled).leaks).toHaveLength(1);
  });

  it("matches short fixture values only as complete literals and template fragments", () => {
    const fixtureNeedles = needlesFor({}, ["betty"]);
    expect(fixtureNeedles.quotedTexts).toContain("fixture-actor");
    expect(fixtureNeedles.templateFragments).toContain("Fixture: ");
    expect(leakIn('var a="fixture-actor";', fixtureNeedles)).toHaveLength(1);
    expect(leakIn('var a="fixture-actor-extra";', fixtureNeedles)).toEqual([]);
    expect(leakIn("var a=`Fixture: ${scoped} of ${source}`;", fixtureNeedles)).toHaveLength(1);
  });

  it("keeps the production label while limiting the old exemption to fixtures", () => {
    const label = needlesFor(
      { betty: { label: "Capability coverage", tab: TEST_ONLY_EXECUTIVE_LABEL } },
      ["betty"],
    );
    expect(label.texts).toContain("Capability coverage");
    expect(label.texts).toContain(TEST_ONLY_EXECUTIVE_LABEL);
    expect(TEST_FIXTURE_NEEDLE_EXEMPTIONS[TEST_ONLY_EXECUTIVE_LABEL]).toContain("Fixture-only");
    expect(NEEDLE_EXEMPTIONS[TEST_ONLY_EXECUTIVE_LABEL]).toBeUndefined();
    expect(NEEDLE_EXEMPTIONS.Unassigned).toContain("chat.roomRouting.unassigned");
  });

  it("adds short executive source-copy needles to the public asset scan", () => {
    const catalogNeedles = needlesFor(CATALOG, ["betty"]);
    expect(catalogNeedles.quotedTexts).toContain("AI First");
    expect(catalogNeedles.quotedTexts).toContain("Mean confidence");
    expect(needles.texts).not.toContain("Mean confidence");
    expect(leakIn('var a="AI First";', catalogNeedles)).toEqual(["text of 8 characters"]);
    expect(leakIn('var a="AI Firstly";', catalogNeedles)).toEqual([]);
  });

  it("checks short readiness copy as a quoted literal and keeps plain labels", () => {
    const catalog = {
      betty: {
        sourceCopy: {
          readiness: {
            defend: "Defend",
            unassigned: "Unassigned",
            coverage: "Capability coverage",
          },
        },
      },
      chat: { roomRouting: { unassigned: "Unassigned" } },
    };
    const ordinary = needlesFor(catalog, []);
    const sourceCopy = needlesFor(catalog, ["betty"]);
    expect(leakIn('const decision="Defend";', ordinary)).toEqual([]);
    expect(leakIn('const decision="Defend";', sourceCopy)).toEqual(["text of 6 characters"]);
    expect(NEEDLE_EXEMPTIONS.Unassigned).toContain("chat.roomRouting.unassigned");
    expect(sourceCopy.quotedTexts).not.toContain("Unassigned");
    expect(sourceCopy.texts).toContain("Capability coverage");
    expect(leakIn("const event=startingMonitor; const read=listMonitors;", sourceCopy)).toEqual([]);
    expect(leakIn('const status="Unassigned";', sourceCopy)).toEqual([]);
    expect(leakIn('const label="Capability coverage";', sourceCopy)).toContain(
      "text of 19 characters",
    );
  });

  it("adds short internal source-copy needles to the public asset scan", () => {
    const catalog = {
      betty: { internalSourceCopy: { scenario: { draftName: "Draft {number}" } } },
    };
    const ordinary = needlesFor(catalog, []);
    const sourceCopy = needlesFor(catalog, ["betty"]);
    expect(leakIn('const name="Draft {number}"', ordinary)).toEqual([]);
    expect(leakIn('const name="Draft {number}"', sourceCopy)).toEqual([]);
    expect(sourceCopy.quotedTexts).toContain("Draft ");
    expect(sourceCopy.templateFragments).toContain("Draft ");
    expect(leakIn("const name=`Draft ${number}`", sourceCopy)).toEqual(["text of 6 characters"]);
    expect(leakIn('const name="Draft "+number', sourceCopy)).toEqual(["text of 6 characters"]);
    expect(sourceCopy.quotedTexts).toContain("Why path");
    expect(leakIn('const label="Source: Why path";', sourceCopy)).toEqual([]);
    expect(leakIn('const label="Why path";', sourceCopy)).toContain("text of 8 characters");
  });

  it("names the file, so a reader knows where to look", () => {
    const report = scanBuild(
      build({ "static/chunks/leak.js": `var a="${BETTY.title}";` }),
      needles,
    );
    expect(report.leaks[0]).toMatch(/^static[\\/]chunks[\\/]leak\.js: /);
  });

  it("does not take a sentence another namespace also says for a gated one", () => {
    const dir = build({ "static/chunks/ok.js": `var a="${CATALOG.common.skip}";` });
    expect(scanBuild(dir, needles).leaks).toEqual([]);
  });

  it("does not take the word betty in a path or a name for the namespace", () => {
    const dir = build({ "static/chunks/route.js": 'var r="/betty/page",betty={a:1};' });
    expect(scanBuild(dir, needles).leaks).toEqual([]);
  });

  it("cannot pass on a build with nothing to read", () => {
    const dir = join(scratch, `b${counter++}`, ".next");
    mkdirSync(dir, { recursive: true });
    expect(scanBuild(dir, needles).problems).toEqual([
      "no files under static/: not a finished build",
    ]);
    const report = scanBuild(dir, needles, { requirePages: true });
    expect(report.problems).toContain("no files under static/: not a finished build");
    for (const locale of LOCALES) {
      expect(report.problems).toContain(`no prerendered HTML for ${locale}`);
      expect(report.problems).toContain(`no RSC payload for ${locale}`);
    }
  });

  it("cannot pass when one locale was not built", () => {
    const dir = build();
    rmSync(join(dir, "server", "app", "tr"), { recursive: true });
    expect(scanBuild(dir, needles, { requirePages: true }).problems).toContain(
      "no prerendered HTML for tr",
    );
    expect(scanBuild(dir, needles).problems).toEqual([]);
  });

  it("reads text in the file it is given, not only the files it expects", () => {
    expect(leakIn("nothing here", needles)).toEqual([]);
    expect(leakIn(BETTY.title, needles)).toHaveLength(1);
  });

  it("tells a finished build from a dev cache", () => {
    const finished = build();
    writeFileSync(join(finished, "BUILD_ID"), "abc");
    expect(isFinishedBuild(finished)).toBe(true);
    expect(isFinishedBuild(build())).toBe(false);
  });
});

/* ---------------------------------------------------------------- the real tree */

const here = join(import.meta.dirname, "..");
const src = join(here, "src");

// Parses every file under `src`, which a loaded machine takes longer over than the default.
describe("the real source", { timeout: 60_000 }, () => {
  it("has no browser path to the catalog", () => {
    const report = scanBrowserClosure(sourceFiles(src), rulesFor(src));
    expect(report.violations).toEqual([]);
    expect(report.computedImports).toEqual([]);
    // The scan walked something: a tree with no client file would pass for the wrong reason.
    expect(report.files.length).toBeGreaterThan(500);
  });

  it("writes no gated sentence into a file a browser can load", () => {
    const catalog = JSON.parse(readFileSync(join(here, "messages", "en.json"), "utf8"));
    const needles = needlesFor(catalog, GATED_NAMESPACES).texts;
    const report = scanBrowserClosure(sourceFiles(src), rulesFor(src));
    // Held copy is read on the server only, and a test imports whatever it likes.
    const found = report.files
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .flatMap((file) =>
        gatedTextInSource(readFileSync(join(src, file), "utf8"), file, needles).map(
          (hit) => `${file} ${hit}`,
        ),
      );
    expect(found).toEqual([]);
  }, 180_000);

  it("adds the walkthrough's Betty copy for the dashboard and the viewer, and no other layout", () => {
    const users = sourceFiles(src)
      .filter((file) => /\bwithBettyTour\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(src, file).split("\\").join("/"))
      .sort();
    expect(users).toEqual(
      [
        "app/[locale]/(dashboard)/layout.tsx",
        "app/[locale]/(viewer)/layout.tsx",
        "lib/client-messages.ts",
      ].sort(),
    );
  });

  it("gives the walkthrough's Betty copy only to a caller the server has granted", () => {
    for (const layout of ["(dashboard)", "(viewer)"]) {
      const text = readFileSync(join(src, "app", "[locale]", layout, "layout.tsx"), "utf8");
      expect(text, layout).toContain("withBettyTour: true");
    }
    // The grant check itself lives in getConsoleMessages: tour copy is added
    // only when requireBetty() grants the caller.
    const clientMessages = readFileSync(join(src, "lib", "client-messages.ts"), "utf8");
    expect(clientMessages).toContain('withBettyTour ? await requireBetty() : "denied"');
    expect(clientMessages).toContain('access === "granted"');
  });

  it("makes every Betty page and the Betty layout ask the server before they return anything", () => {
    const dir = join(src, "app", "[locale]", "(dashboard)", "betty");
    const entries = sourceFiles(dir).filter((file) => /(page|layout)\.tsx$/.test(file));
    expect(entries.length).toBeGreaterThanOrEqual(8);
    const unchecked = entries.filter(
      // The render itself, not only the metadata: `await enforceBetty(); if (x) return x;`
      (file) =>
        !/await enforceBetty\(\);\s*if \((\w+)\) return \1;/.test(readFileSync(file, "utf8")),
    );
    expect(unchecked.map((file) => relative(src, file))).toEqual([]);
  });

  it("finds a gated loader called before the gate, or in a file with none", () => {
    const bad = {
      first: "const rows = loadAccountVisionRows();\nconst gate = await enforceBetty();",
      none: "export default function Page() { return loadHeldCopy(); }",
      messages: "const m = await getGatedMessages();\nawait enforceBetty();",
    };
    expect(loadersBeforeGate(bad.first)).toEqual(["loadAccountVisionRows"]);
    expect(loadersBeforeGate(bad.none)).toEqual(["loadHeldCopy"]);
    expect(loadersBeforeGate(bad.messages)).toEqual(["getGatedMessages"]);
    // The metadata's gate does not cover a call in a different function below it.
    expect(
      loadersBeforeGate(
        "export async function generateMetadata() { if (await enforceBetty()) return {}; }\nexport default async function Page() { return loadHeldCopy(); }",
      ),
    ).toEqual(["loadHeldCopy"]);
    expect(
      loadersBeforeGate(
        "const gate = await enforceBetty();\nif (gate) return gate;\nreturn loadHeldCopy();",
      ),
    ).toEqual([]);
    expect(loadersBeforeGate("export default function Page() { return null; }")).toEqual([]);
  });

  it("calls the Betty data and text loaders only from a Betty page, after its gate", () => {
    const dir = join(src, "app");
    const betty = join(dir, "[locale]", "(dashboard)", "betty");
    const callers = sourceFiles(dir)
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        GATED_LOADERS.some((name) => new RegExp(`\\b${name}\\(`).test(readFileSync(file, "utf8"))),
      );
    expect(callers.length).toBeGreaterThan(3);
    for (const file of callers) {
      expect(file.startsWith(betty), relative(src, file)).toBe(true);
      expect(loadersBeforeGate(readFileSync(file, "utf8")), relative(src, file)).toEqual([]);
    }
  });

  it("holds each Betty page's metadata behind the same check", () => {
    const dir = join(src, "app", "[locale]", "(dashboard)", "betty");
    const withMetadata = sourceFiles(dir).filter((file) =>
      /generateMetadata/.test(readFileSync(file, "utf8")),
    );
    expect(withMetadata.length).toBeGreaterThan(0);
    for (const file of withMetadata) {
      expect(readFileSync(file, "utf8"), relative(src, file)).toMatch(
        /generateMetadata\(\)[^{]*\{\s*if \(await enforceBetty\(\)\) return \{\};/,
      );
    }
  });

  it("still has the server module the guard keeps browser code from", () => {
    expect(readFileSync(join(src, "i18n.ts"), "utf8")).toContain("messages/en.json");
  });

  it("sends no provider the whole catalog", () => {
    const found = sourceFiles(src).flatMap((file) =>
      wholeCatalogProviders(readFileSync(file, "utf8"), file).map(
        (hit) => `${relative(src, file)} ${hit}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it("asks next-intl for the whole catalog in one module, which says who may have it", () => {
    const users = sourceFiles(src)
      .filter((file) => /\bgetMessages\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(src, file));
    expect(users).toEqual(["lib/client-messages.ts"]);
  });

  it("gives the gated namespaces only to the Betty layout", () => {
    const users = sourceFiles(src)
      .filter((file) => /\bgetGatedMessages\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(src, file).split("\\").join("/"))
      .sort();
    expect(users).toEqual(["app/[locale]/(dashboard)/betty/layout.tsx", "lib/client-messages.ts"]);
  });

  /** Public entries, the way `ROOT_NAMESPACES` and `PUBLIC_ROUTE_NAMESPACES` describe them. */
  const app = join(src, "app", "[locale]");
  const entriesUnder = (dir: string) =>
    sourceFiles(join(app, dir)).filter((file) => /(page|layout|route|error)\.tsx?$/.test(file));
  const rootEntries = [
    join(app, "layout.tsx"),
    join(app, "page.tsx"),
    join(app, "error.tsx"),
    ...["(auth)", "auth", "legal"].flatMap(entriesUnder),
  ];
  /** Reads `useTranslations()` with no namespace, and what it reads is named here. */
  const UNSCOPED_ALLOWED = { "components/chat/tool-results/coding-task-revert.tsx": ["errors"] };

  const namesOf = (entries: string[]) => {
    const report = reachableNamespaces(entries, src);
    expect(report.unscoped.filter((file) => !(file in UNSCOPED_ALLOWED))).toEqual([]);
    return [...report.namespaces.keys()];
  };

  it("sends the root layout what the public pages read, and not more", () => {
    expect(namesOf(rootEntries)).toEqual([...ROOT_NAMESPACES].sort());
  });

  for (const [route, extra] of Object.entries(PUBLIC_ROUTE_NAMESPACES)) {
    it(`sends the ${route} route what it reads beyond the root, and not more`, () => {
      const read = namesOf([...rootEntries, ...entriesUnder(route)]);
      expect(
        read.filter((name) => !(ROOT_NAMESPACES as readonly string[]).includes(name)).sort(),
      ).toEqual([...extra].sort());
    });
  }

  it("lets no public page read a gated namespace", () => {
    const all = [...rootEntries, ...Object.keys(PUBLIC_ROUTE_NAMESPACES).flatMap(entriesUnder)];
    const report = reachableNamespaces(all, src);
    for (const gated of GATED_NAMESPACES)
      expect([...report.namespaces.keys()]).not.toContain(gated);
    const allowed = Object.keys(UNSCOPED_ALLOWED);
    expect(report.unscoped.filter((file) => !allowed.includes(file))).toEqual([]);
  });
});

/**
 * The same leak check over a real build, which is the evidence that matters: source can
 * look right and the build still emit the catalog. Runs when `.next` was built here (CI
 * does it after `next build`, with `bun run check:public-catalog`); without one it is
 * skipped, and says so.
 */
const nextDir = process.env.PUBLIC_CATALOG_NEXT_DIR ?? join(here, ".next");
const built = (() => {
  try {
    return isFinishedBuild(nextDir);
  } catch {
    return false;
  }
})();

describe.skipIf(!built)("the real build", () => {
  it("holds no gated text in static files, HTML or RSC, in any locale", () => {
    const catalog = JSON.parse(readFileSync(join(here, "messages", "en.json"), "utf8"));
    const report = scanBuild(nextDir, needlesFor(catalog, GATED_NAMESPACES));
    expect(report.problems).toEqual([]);
    expect(report.leaks).toEqual([]);
  });
});
