// Builds a local preview of executive_app.html with invented fixture data, for a browser check.
// The platform serves lib/ beside a published page; here the kit is copied from the repo's artifact library.
// Usage (repository root): node scripts/betty_apps/app_preview/make_preview.mjs <out-dir>
// Then open <out-dir>/index.html in a browser. Nothing is sent anywhere: the data is invented and inline.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(process.argv[2] ?? "preview");
const kitDir = join(here, "..", "..", "..", "backend", "app", "core", "catalog", "artifact_lib");
const html = readFileSync(join(here, "..", "executive_app.html"), "utf8");

const card = (headline, severity, validation_status) => ({
  id: headline, headline,
  evidence_summary: `Invented evidence for ${headline}: a short sentence that explains the signal in plain words.`,
  recommended_action: `Invented action for ${headline}.`,
  confidence_label: severity >= 8 ? "High" : severity >= 5 ? "Medium" : "Low",
  validation_status, rbac_scope: "org", why_paths: "fixture", severity_score: severity,
});

const fixture = {
  scope_rollup: {
    status: "ok", truncated: false, limit: 1000,
    records: [
      { id: "fx-my", country_code: "MY", country: "Malaysia", default_scope_mode: "all", scope_basis: "fixture", source_headcount: 50, scoped_headcount: 50, excluded_headcount: 0, refreshed_at: "2026-11-09T08:00:00Z" },
      { id: "fx-sg", country_code: "SG", country: "Singapore", default_scope_mode: "scoped", scope_basis: "fixture rule", source_headcount: 1200, scoped_headcount: 900, excluded_headcount: 300, refreshed_at: "2026-11-09T08:00:00Z" },
    ],
  },
  insight_cards: {
    status: "ok", truncated: false, limit: 1000,
    records: [
      card("Headline B", 9, "Approved"), card("Headline A", 9, "validated"), card("Headline C", 7, "Pending"),
      card("Headline D with a deliberately long title that should wrap cleanly inside its card on a narrow phone", 8, ""),
      card("Headline Z", 6, "Needs review"), card("Headline F", 5, "VALIDATED"), card("Headline G", 4, "Approved - pending legal"),
      card("Headline H", 3, "unreviewed"), card("Headline I", 2, "approved"), card("Headline J", 1, "validated"),
      card("Headline K", 0, "Pending"), card("Headline top", 10, "approved"),
    ],
  },
};

const stub = `<script>window.agenticos = { onData: function (render) { render(${JSON.stringify(fixture)}); } };</script>\n`;
const marker = '<script id="executive-logic">';
if (!html.includes(marker)) throw new Error("executive-logic block not found");
const preview = html.replace(marker, stub + marker);

mkdirSync(join(outDir, "lib"), { recursive: true });
writeFileSync(join(outDir, "index.html"), preview, "utf8");
for (const name of ["agenticos-3.css", "agenticos-3.js", "lucide-1.46.0.min.js"]) {
  copyFileSync(join(kitDir, name), join(outDir, "lib", name));
}
console.log(`preview written: ${join(outDir, "index.html")} (invented fixture data, 12 insight cards, SG source 1200)`);
