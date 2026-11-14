import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Builds a standalone preview from the PG02 synthetic fixture. It does not change the App.
// Usage (repo root): node scripts/betty_apps/app_preview/make_pg02_landscape_preview.mjs <out-dir>
const here = dirname(fileURLToPath(import.meta.url));
const apps = resolve(here, "..");
const root = resolve(here, "../../..");
const out = resolve(process.argv[2] ?? "preview");

const fixture = JSON.parse(readFileSync(resolve(apps, "fixtures/pg02_landscape.json"), "utf8"));
let html = readFileSync(resolve(apps, "pg02_landscape_app.html"), "utf8");
const stub = `<script>window.agenticos={onData:function(render){setTimeout(function(){render(${JSON.stringify(fixture.bindings)})},0)}};</script>\n`;
html = html.replace('<script id="pg02-logic">', () => stub + '<script id="pg02-logic">');

mkdirSync(resolve(out, "lib"), { recursive: true });
writeFileSync(resolve(out, "index.html"), html);
copyFileSync(resolve(root, "backend/app/core/catalog/artifact_lib/agenticos-3.css"), resolve(out, "lib/agenticos-3.css"));
console.log(resolve(out, "index.html"));
