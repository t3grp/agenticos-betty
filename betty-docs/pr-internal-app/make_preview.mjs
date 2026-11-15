// Builds a local preview of the Source Controls App (/internal) with the pinned #56 synthetic fixture, for a browser capture.
// Usage (repository root): node betty-docs/pr-internal-app/make_preview.mjs <contract-dir> <country: SG|SEA> <out-dir>
// Nothing is sent anywhere: the stub App hands the fixture to the page's agenticos.onData callback.
// The CSS kit is copied from the repo's artifact library, as in scripts/betty_apps/app_preview.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [contractArg, country, outArg] = process.argv.slice(2);
if (!contractArg || !country || !outArg) throw new Error("usage: make_preview.mjs <contract-dir> <SG|SEA> <out-dir>");
if (!["SG", "SEA"].includes(country)) throw new Error("country must be SG or SEA");
const contract = resolve(contractArg);
const outDir = resolve(outArg);
const kitDir = resolve("backend/app/core/catalog/artifact_lib");
const pagePath = resolve("scripts/betty_apps/internal_app.html");
const html = readFileSync(pagePath, "utf8");
const fixture = JSON.parse(readFileSync(join(contract, "betty_apps", "fixtures", "batch2.json"), "utf8"));

const binding = (records) => ({ status: "ok", truncated: false, limit: 1000, count: records.length, records });
const manifest = JSON.parse(readFileSync(join(contract, "betty_apps", "batch2_bindings.json"), "utf8"));
const data = Object.fromEntries(manifest.apps.internal.map((name) => [name, binding(fixture.bindings[name])]));

const stub = `<script>window.agenticos = { onData: function (render) { var s = document.getElementById("country-filter"); if (s) s.value = ${JSON.stringify(country)}; render(${JSON.stringify(data)}); } };</script>\n`;
const marker = '<script id="view-logic">';
if (!html.includes(marker)) throw new Error("view-logic block not found");
mkdirSync(join(outDir, "lib"), { recursive: true });
writeFileSync(join(outDir, "index.html"), html.replace(marker, stub + marker), "utf8");
for (const name of ["agenticos-3.css", "agenticos-3.js", "lucide-1.46.0.min.js"]) copyFileSync(join(kitDir, name), join(outDir, "lib", name));
console.log(`preview written: ${join(outDir, "index.html")} (country ${country}, synthetic pinned fixture)`);
