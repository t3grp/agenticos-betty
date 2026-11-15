// Builds local previews of readiness_app.html for a browser check. Invented or synthetic data only.
// Usage (repository root): node betty-docs/pr-readiness-app/capture/make_preview.mjs <out-dir> [fixture.json]
//   <out-dir>/pending/index.html : no data delivered yet (the loading state a viewer sees first)
//   <out-dir>/ready/index.html   : fixture rows delivered through a stubbed agenticos.onData
// The kit CSS is copied from the artifact library beside the page, as the platform serves lib/ beside a published page.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");
const outDir = resolve(process.argv[2] ?? "preview");
const fixturePath = resolve(process.argv[3] ?? join(repo, "scripts", "betty_apps", "fixtures", "skills_composition.json"));
const html = readFileSync(join(repo, "scripts", "betty_apps", "readiness_app.html"), "utf8");
const kit = join(repo, "backend", "app", "core", "catalog", "artifact_lib", "agenticos-3.css");

const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const data = { skills_readiness: { status: "ok", records: fixture.rows, count: fixture.rows.length, truncated: false, limit: 1000 } };

function write(name, stub) {
  const dir = join(outDir, name);
  mkdirSync(join(dir, "lib"), { recursive: true });
  copyFileSync(kit, join(dir, "lib", "agenticos-3.css"));
  const page = html.replace("</head>", `${stub}\n</head>`);
  writeFileSync(join(dir, "index.html"), page);
}

write("pending", "");
write("ready", `<script>window.agenticos={onData:function(cb){setTimeout(function(){cb(${JSON.stringify(data)})},0)}};</script>`);
console.log(`wrote ${outDir}/pending and ${outDir}/ready from ${fixturePath}`);
