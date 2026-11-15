// Builds a local preview of one M3 page with the pinned synthetic fixture, for a browser check.
// Usage (repository root): node betty-docs/pr-skills-views/make_preview.mjs <page.html> <fixture.json> <out-dir>
// Nothing is sent anywhere: the stub App hands the fixture to the page's agenticos.onData callback.
// The page's CSS kit is copied from the repo's artifact library, as in scripts/betty_apps/app_preview.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [pagePath, fixturePath, outArg] = process.argv.slice(2);
if (!pagePath || !fixturePath || !outArg) throw new Error("usage: make_preview.mjs <page.html> <fixture.json> <out-dir>");
const outDir = resolve(outArg);
const kitDir = resolve("backend/app/core/catalog/artifact_lib");
const html = readFileSync(pagePath, "utf8");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const data = { skills_readiness: { status: "ok", truncated: false, limit: 1000, count: fixture.rows.length, records: fixture.rows } };

const stub = `<script>window.agenticos = { onData: function (render) { render(${JSON.stringify(data)}); } };</script>\n`;
const marker = '<script id="view-logic">';
if (!html.includes(marker)) throw new Error("view-logic block not found");
mkdirSync(join(outDir, "lib"), { recursive: true });
writeFileSync(join(outDir, "index.html"), html.replace(marker, stub + marker), "utf8");
for (const name of ["agenticos-3.css", "agenticos-3.js", "lucide-1.46.0.min.js"]) copyFileSync(join(kitDir, name), join(outDir, "lib", name));
console.log(`preview written: ${join(outDir, "index.html")} (synthetic pinned fixture, ${fixture.rows.length} rows)`);
