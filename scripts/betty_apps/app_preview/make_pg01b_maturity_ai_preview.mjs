import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Builds a preview of pg01b_maturity_ai_app.html with the synthetic fixture. The page itself is not changed.
// Usage (repo root): node scripts/betty_apps/app_preview/make_pg01b_maturity_ai_preview.mjs <out-dir>
// Then open <out-dir>/index.html in a browser.
const here = dirname(fileURLToPath(import.meta.url));
const apps = resolve(here, "..");
const root = resolve(here, "../../..");
const out = resolve(process.argv[2] ?? "preview");

const fixture = JSON.parse(readFileSync(resolve(apps, "fixtures/pg01b_maturity_ai.json"), "utf8"));
let html = readFileSync(resolve(apps, "pg01b_maturity_ai_app.html"), "utf8");
const stub = `<script>window.agenticos={onData:function(render){setTimeout(function(){render(${JSON.stringify(fixture.bindings)})},0)}};</script>\n`;
html = html.replace('<script id="pg01b-logic">', () => stub + '<script id="pg01b-logic">');

mkdirSync(resolve(out, "lib"), { recursive: true });
writeFileSync(resolve(out, "index.html"), html);
copyFileSync(resolve(root, "backend/app/core/catalog/artifact_lib/agenticos-3.css"), resolve(out, "lib/agenticos-3.css"));
console.log(resolve(out, "index.html"));
