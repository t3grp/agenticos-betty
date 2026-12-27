import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(root, "template.html");
const targetPath = resolve(root, "../betty_dashboard_app.html");
const template = await readFile(templatePath, "utf8");
const [styleSource, license, jsBuild] = await Promise.all([
  readFile(resolve(root, "src/styles.css"), "utf8"),
  readFile(resolve(root, "BOARDUI-LICENSE"), "utf8"),
  build({
    entryPoints: [resolve(root, "src/main.tsx")],
    outfile: resolve(root, "boardui.js"),
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: ["es2020"],
    jsx: "automatic",
    legalComments: "none",
    write: false,
  }),
]);
const css = await postcss([tailwindcss()]).process(styleSource, { from: resolve(root, "src/styles.css") });
const script = jsBuild.outputFiles.find((file) => file.path.endsWith(".js"))?.text;
if (!script) throw new Error("esbuild did not produce a JavaScript bundle");
if (!template.includes("<!-- BOARDUI_CSS -->") || !template.includes("<!-- BOARDUI_JS -->")) {
  throw new Error("The template is missing BoardUI bundle markers");
}
const notice = `<!-- BoardUI free component subset. MIT License. Copyright (c) 2026 Mertcan Dundar Esmergul. Adapted from t3grp/t3UI and Betty Next; see the full notice in this HTML comment.\n${license.trim()}\n-->`;
const output = template
  .replace("<!-- BOARDUI_CSS -->", () => `<style data-boardui-inline>\n${css.css}\n</style>`)
  .replace("<!-- BOARDUI_JS -->", () => `${notice}\n<script data-boardui-inline>\n${script}\n</script>`);
await writeFile(targetPath, output);
const rawBytes = Buffer.byteLength(output, "utf8");
process.stdout.write(JSON.stringify({ artifact: "scripts/betty_apps/betty_dashboard_app.html", raw_bytes: rawBytes, raw_mib: Number((rawBytes / 1048576).toFixed(3)) }) + "\n");
