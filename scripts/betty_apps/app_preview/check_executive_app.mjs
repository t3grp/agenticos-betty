// Fixture check for scripts/betty_apps/executive_app.html.
// Runs the page's pure logic block (id="executive-logic") in a sandbox with invented rows. No network, no browser.
// Run from the repository root:  node scripts/betty_apps/app_preview/check_executive_app.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "..", "executive_app.html"), "utf8");
const expected = JSON.parse(readFileSync(join(here, "expected_bindings.json"), "utf8"));

const match = html.match(/<script id="executive-logic">([\s\S]*?)<\/script>/);
assert.ok(match, "executive-logic block not found");
const sandbox = {};
vm.runInNewContext(match[1], sandbox);
const { computeView, BINDINGS } = sandbox;
// Objects made inside the vm sandbox have another realm's prototypes; compare plain JSON copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

// 1. The page reads exactly the manifest's fields, for each binding (#40 executive_bindings.json).
for (const [name, binding] of Object.entries(expected.bindings)) {
  assert.deepEqual(plain(BINDINGS[name]).sort(), Object.keys(binding.fields).sort(), `${name} fields differ from manifest`);
}
assert.equal(expected.bindings.insight_cards.limit, 1000);
assert.equal(expected.bindings.scope_rollup.limit, 1000);

const ok = (records, extra = {}) => ({
  scope_rollup: { status: "ok", records: [], truncated: false, ...extra.scope },
  insight_cards: { status: "ok", records: [], truncated: false, ...extra.insights },
  ...extra.root,
});

// 2. Invented fixture A: totals from rows, SG only, pending rule, top 8 order.
const scopeRows = [
  { id: "1", country_code: "MY", country: "Malaysia", source_headcount: 9999, scoped_headcount: 1, excluded_headcount: 1, refreshed_at: "2026-01-01T00:00:00Z" },
  { id: "2", country_code: "SG", country: "Singapore", source_headcount: 1200, scoped_headcount: 900, excluded_headcount: 300, refreshed_at: "2026-11-09T08:00:00Z" },
];
const card = (headline, severity, validation_status) => ({
  id: headline, headline, evidence_summary: "e", recommended_action: "a", confidence_label: "High",
  validation_status, rbac_scope: "org", why_paths: "p", severity_score: severity,
});
const cards = [
  card("Headline B", 9, "Approved"),
  card("Headline A", 9, "validated"),
  card("Headline C", 7, "Pending"),
  card("H D", 8, ""),
  card("Headline Z pending", 6, "Needs review"),
  card("H F", 5, "VALIDATED"),
  card("H G", 4, "Approved - pending legal"),
  card("H H", 3, "unreviewed"),
  card("H I", 2, "approved"),
  card("H J", 1, "validated"),
  card("H K", 0, "Pending"),
  card("H top", 10, "approved"),
];
const viewA = computeView(ok(null, { scope: { records: scopeRows }, insights: { records: cards } }));
assert.equal(viewA.error, undefined);
assert.equal(viewA.country, "Singapore");
assert.deepEqual(plain(viewA.kpis), { source: 1200, scoped: 900, excluded: 300, pending: 3 });
// Pending counts only the top 8 displayed: H D (blank), Headline C (Pending), Headline Z (Needs review) = 3.
// Not pending in the top 8: H top, Headline A, Headline B, H F (VALIDATED), H G ("Approved - pending legal").
// Outside the top 8, H H (unreviewed) and H K (Pending) are not counted.
assert.equal(viewA.insightCount, 12);
assert.deepEqual(
  plain(viewA.insights.map((i) => i.headline)),
  ["H top", "Headline A", "Headline B", "H D", "Headline C", "Headline Z pending", "H F", "H G"],
  "top 8 by severity, ties by headline",
);

// 3. Falsifiable check from the brief: approved, validated and pending yield exactly 1 pending.
const viewB = computeView(ok(null, {
  scope: { records: [scopeRows[1]] },
  insights: { records: [card("x", 1, "Approved"), card("y", 1, "validated"), card("z", 1, "Pending")] },
}));
assert.equal(viewB.kpis.pending, 1);

// 3b. Regression: nine cards, top 8 all approved, ninth (lowest severity) pending. Pending shown must be 0.
const nineCards = [
  card("N1", 9, "approved"), card("N2", 8, "approved"), card("N3", 7, "approved"), card("N4", 6, "approved"),
  card("N5", 5, "approved"), card("N6", 4, "approved"), card("N7", 3, "approved"), card("N8", 2, "approved"),
  card("N9", 1, "Pending"),
];
const viewE = computeView(ok(null, { scope: { records: [scopeRows[1]] }, insights: { records: nineCards } }));
assert.equal(viewE.insightCount, 9);
assert.equal(viewE.insights.length, 8);
assert.equal(viewE.kpis.pending, 0);

// 4. Empty insight stream is a valid view, not an error.
const viewC = computeView(ok(null, { scope: { records: [scopeRows[1]] }, insights: { records: [] } }));
assert.equal(viewC.error, undefined);
assert.equal(viewC.insights.length, 0);
assert.equal(viewC.kpis.pending, 0);

// 5. Failure states: unavailable binding, missing SG row, two SG rows, missing binding.
assert.match(computeView(ok(null, { scope: { status: "unavailable", records: [scopeRows[1]] } })).error, /scope_rollup is unavailable/);
assert.match(computeView(ok(null, { insights: { status: "unavailable" }, scope: { records: [scopeRows[1]] } })).error, /insight_cards is unavailable/);
assert.match(computeView(ok(null, { scope: { records: [scopeRows[0]] } })).error, /found 0/);
assert.match(computeView(ok(null, { scope: { records: [scopeRows[1], { ...scopeRows[1], id: "3" }] } })).error, /found 2/);
assert.match(computeView({ scope_rollup: { status: "ok", records: [] } }).error, /insight_cards is missing/);

// 6. Truncation is reported, not hidden.
const viewD = computeView(ok(null, { scope: { records: [scopeRows[1]] }, insights: { records: cards, truncated: true } }));
assert.equal(viewD.truncated, true);

console.log("executive_app fixture checks: all passed");
console.log(`  bindings: ${Object.keys(expected.bindings).join(", ")} match the manifest (8 fields each, limit 1000)`);
console.log(`  fixture A: source ${viewA.kpis.source}, scoped ${viewA.kpis.scoped}, excluded ${viewA.kpis.excluded}, pending ${viewA.kpis.pending}, top ${viewA.insights.length}`);
console.log("  fixture B: approved/validated/pending -> pending 1");
