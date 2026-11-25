import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  importsIn,
  keyWords,
  leakyMessagePaths,
  resolveLocal,
  scanClientClosure,
} from "./data-flow-guards";

// The leak guards are only worth having if they fail when the problem comes back. These tests give
// each guard a catalog or a source tree that has the problem, and a clean one.

describe("leakyMessagePaths", () => {
  const rules = { under: ["betty", "dataFlow"], value: /postgres/i, keyWord: /^(aws|s3)$/i };
  const clean = { betty: { dataFlow: { a: { b: "A database" } }, other: { c: "Postgres" } } };

  it("passes a clean catalog and ignores messages outside the namespace", () => {
    expect(leakyMessagePaths(clean, rules)).toEqual([]);
  });

  it("flags a vendor in a value, however deep", () => {
    const bad = { betty: { dataFlow: { a: { b: { c: "Runs on Postgres" } } } } };
    expect(leakyMessagePaths(bad, rules)).toEqual(["betty.dataFlow.a.b.c (value)"]);
  });

  it("flags a vendor in a key, camelCase or kebab-case, without printing a value", () => {
    const bad = {
      betty: { dataFlow: { awsServer: "Cloud server", "s3-bucket": "Files", fine: "x" } },
    };
    expect(leakyMessagePaths(bad, rules)).toEqual([
      "betty.dataFlow.awsServer (key awsServer)",
      "betty.dataFlow.s3-bucket (key s3-bucket)",
    ]);
  });

  it("flags a key that is a whole file name", () => {
    const bad = { betty: { dataFlow: { "load-sea-headcount.py": "x" } } };
    expect(leakyMessagePaths(bad, { under: ["betty", "dataFlow"], key: /\.py$/ })).toEqual([
      "betty.dataFlow.load-sea-headcount.py (key load-sea-headcount.py)",
    ]);
  });

  it("reads keys as words", () => {
    expect(keyWords("awsServer")).toEqual(["aws", "Server"]);
    expect(keyWords("built-in")).toEqual(["built", "in"]);
    expect(keyWords("m_m1")).toEqual(["m", "m1"]);
  });
});

describe("importsIn", () => {
  it("reads static, side-effect, re-export, require and dynamic imports", () => {
    const text = `
      import a from "./a";
      import { b,
        c } from "@/lib/b";
      import "./side";
      export * from "./re";
      const d = require("./d");
      const e = () => import("./e");
      const f = dynamic(() => import(\`./f\`));
    `;
    expect(importsIn(text).specifiers.sort()).toEqual(
      ["./a", "@/lib/b", "./side", "./re", "./d", "./e", "./f"].sort(),
    );
  });

  it("ignores type-only imports, which the compiler erases", () => {
    expect(importsIn(`import type { T } from "@/lib/betty/server/x";`).specifiers).toEqual([]);
    expect(importsIn(`export type { T } from "./t";`).specifiers).toEqual([]);
  });

  it("reports an import whose path is computed", () => {
    expect(importsIn("const m = await import(`./locale-${name}`);").computed).toHaveLength(1);
    expect(importsIn("const m = await import(path);").computed).toEqual(["path"]);
    expect(importsIn(`const m = await import("./ok");`).computed).toEqual([]);
  });
});

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "flow-guard-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const rules = (srcRoot: string) => ({
  srcRoot,
  serverOnly: ["server/"],
  forbidden: [/coolify-load/, /["'`]rds["'`]/],
});

describe("scanClientClosure", () => {
  const entry = (root: string) => [join(root, "ui/view.tsx")];

  it("passes a client tree that stays clear of the server and the forbidden text", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nimport { x } from "../shared/util";\nexport const v = x;`,
      "shared/util.ts": "export const x = 1;",
    });
    const report = scanClientClosure(entry(root), rules(root));
    expect(report.serverImports).toEqual([]);
    expect(report.textHits).toEqual([]);
    expect(report.files).toEqual(["shared/util.ts", "ui/view.tsx"]);
  });

  it("finds a static import of a server file", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nimport { s } from "../server/secret";`,
      "server/secret.ts": "export const s = 1;",
    });
    expect(scanClientClosure(entry(root), rules(root)).serverImports).toEqual(["server/secret.ts"]);
  });

  it("finds a dynamic import of a server file", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nexport const load = () => import("../server/secret");`,
      "server/secret.ts": "export const s = 1;",
    });
    expect(scanClientClosure(entry(root), rules(root)).serverImports).toEqual(["server/secret.ts"]);
  });

  it("follows shared directories and index files to a server file", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nimport { h } from "../shared/helpers";`,
      "shared/helpers/index.ts": `export { s as h } from "../../server/secret";`,
      "server/secret.ts": "export const s = 1;",
    });
    expect(scanClientClosure(entry(root), rules(root)).serverImports).toEqual(["server/secret.ts"]);
  });

  it("finds forbidden text in a shared file two imports away", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nimport "../shared/a";`,
      "shared/a.ts": `import "./b";`,
      "shared/b.ts": `export const file = "coolify-load-atp-facts.mjs";`,
    });
    expect(scanClientClosure(entry(root), rules(root)).textHits).toEqual([
      expect.stringContaining("shared/b.ts"),
    ]);
  });

  it("finds a quoted table or product id", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nexport const id = "rds";`,
    });
    expect(scanClientClosure(entry(root), rules(root)).textHits).toHaveLength(1);
  });

  it("reports a computed dynamic import, which it cannot follow", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nexport const load = (n: string) => import(\`../shared/\${n}\`);`,
    });
    expect(scanClientClosure(entry(root), rules(root)).computedImports).toHaveLength(1);
  });

  it("allows a named computed import only for that file and argument", () => {
    const root = tree({
      "ui/view.tsx": `"use client";\nexport const load = (n: string) => import(\`../m/\${n}.json\`);`,
    });
    const arg = "`../m/${n}.json`";
    const allowed = scanClientClosure(entry(root), {
      ...rules(root),
      allowComputed: [{ file: "ui/view.tsx", arg }],
    });
    expect(allowed.computedImports).toEqual([]);
    expect(allowed.allowedUsed).toHaveLength(1);
    const other = scanClientClosure(entry(root), {
      ...rules(root),
      allowComputed: [{ file: "ui/other.tsx", arg }],
    });
    expect(other.computedImports).toHaveLength(1);
  });

  it("resolves aliases, extensions and directories, and leaves packages alone", () => {
    const root = tree({ "lib/a.ts": "", "lib/dir/index.tsx": "", "ui/view.tsx": "" });
    const from = join(root, "ui/view.tsx");
    expect(resolveLocal(from, "@/lib/a", root)).toBe(join(root, "lib/a.ts"));
    expect(resolveLocal(from, "../lib/dir", root)).toBe(join(root, "lib/dir/index.tsx"));
    expect(resolveLocal(from, "react", root)).toBeNull();
  });

  it("answers null for a local import that points at no file, so the scan skips it", () => {
    const root = tree({ "lib/a.ts": "", "ui/view.tsx": "" });
    const from = join(root, "ui/view.tsx");
    expect(resolveLocal(from, "@/lib/missing", root)).toBeNull();
    expect(resolveLocal(from, "./missing", root)).toBeNull();
  });
});
