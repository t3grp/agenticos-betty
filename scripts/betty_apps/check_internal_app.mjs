// Callback checks for the Source Controls App (/internal).
// Usage: node check_internal_app.mjs [contract-dir] [html-path]
//   contract-dir: a checkout of the #56 batch 2 contract (betty_apps/batch2_bindings.json,
//                 betty_apps/fixtures/batch2.json). Defaults to the copy at the pinned SHA.
//   html-path:    the page to check. Defaults to internal_app.html beside this file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const contract = resolve(process.argv[2] || join(here, "..", "..", "..", "pixel-betty", ".contract-39935d8"));
const htmlPath = resolve(process.argv[3] || join(here, "internal_app.html"));
const html = readFileSync(htmlPath, "utf8");
const manifest = JSON.parse(readFileSync(join(contract, "betty_apps", "batch2_bindings.json"), "utf8"));
const fixture = JSON.parse(readFileSync(join(contract, "betty_apps", "fixtures", "batch2.json"), "utf8"));

const block = html.match(/<script id="view-logic">([\s\S]*?)<\/script>/);
assert.ok(block, "view-logic block exists");
const logic = {};
vm.runInNewContext(block[1], logic);
const plain = (value) => JSON.parse(JSON.stringify(value));

// The page binds exactly these three contract bindings, each with the same fields and table.
const BOUND = ["insight_cards", "data_quality_by_source", "world_requirements"];
for (const name of BOUND) {
  const binding = manifest.bindings[name];
  assert.ok(binding, `${name} exists in the #56 manifest`);
  assert.equal(binding.table, logic.BINDINGS[name].table, `${name} table matches the manifest`);
  assert.deepEqual(Object.keys(logic.BINDINGS[name].fields).sort(), Object.keys(binding.fields).sort(), `${name} fields match the manifest`);
  assert.equal(binding.limit, 1000, `${name} limit is 1000`);
  assert.equal(logic.BINDINGS[name].limit, 1000, `${name} page limit is 1000`);
  assert.ok(Object.keys(logic.BINDINGS[name].fields).length <= 34, `${name} stays within the field budget`);
}
assert.equal(Object.keys(logic.BINDINGS).length, 3, "page binds three contract bindings only");

// Binding results as the App bridge delivers them.
const ok = (records) => ({ status: "ok", records, count: records.length, truncated: false, limit: 1000 });
const bundle = (overrides = {}) => ({
  insight_cards: ok(fixture.bindings.insight_cards),
  data_quality_by_source: ok(fixture.bindings.data_quality_by_source),
  world_requirements: ok(fixture.bindings.world_requirements),
  ...overrides,
});
const card = (headline, scope, severity, extra = {}) => ({
  country_scope: scope, headline, evidence_summary: "e", recommended_action: "a", confidence_label: "High",
  validation_status: "Validated", rbac_scope: scope, why_paths: `why-${headline}`, severity_score: severity, ...extra,
});
const req = (scope, id, skill, priority) => ({ country_scope: scope, skill_requirement_id: id, skill_name: skill, priority_level: priority, time_horizon: "Y2030", source_type: "Analyst" });
const quality = (family, rows, findings, status) => ({ source_family: family, raw_row_count: rows, finding_count: findings, quality_status: status });

// 1. Fixture, SG: the page shows the source's order and scope.
{
  const view = logic.viewState(bundle(), "SG");
  assert.equal(view.state, "ok");
  assert.deepEqual(view.cards.map((c) => c.severity_score), [90, 70, 50], "SG cards sorted severity desc");
  assert.deepEqual(view.cards.map((c) => c.headline), ["Cloud gap", "Data gap", "Pricing gap"]);
  assert.equal(view.answers[0].answer, "Cloud gap", "Q1 is the top card's headline");
  assert.equal(view.answers[1].answer, "Build cloud bench", "Q2 is the top card's recommended action");
  assert.equal(view.answers[2].answer, "Cloud", "Q3 is the first requirement (SG first, priority 1)");
  assert.equal(view.answers[3].answer, "why-1", "Q4 traces to the top card's why path (fixture value)");
  assert.deepEqual(view.requirements.map((r) => r.skill_name), ["Cloud", "AI", "Data"], "SG requirements first, then SEA, priority asc");
}

// 2. SEA scope: only SEA cards; SEA requirements first.
{
  const view = logic.viewState(bundle(), "SEA");
  assert.equal(view.state, "ok");
  assert.deepEqual(view.cards.map((c) => c.country_scope), ["SEA"], "SEA shows SEA cards only");
  assert.equal(view.answers[0].answer, "Data gap");
  assert.deepEqual(view.requirements.map((r) => r.skill_name), ["Data"], "SEA scope returns SEA requirements only (source: scope = 'SEA')");
}

// 3. Quality is source-wide: identical for SG and SEA.
{
  const sg = logic.viewState(bundle(), "SG");
  const sea = logic.viewState(bundle(), "SEA");
  assert.deepEqual(sg.quality, sea.quality, "quality does not change with country");
  assert.equal(sg.quality.length, 3);
}

// 4. Top 8 and the count of more: 10 SG cards -> 8 shown, 2 not shown.
{
  const rows = Array.from({ length: 10 }, (_, i) => card(`H${String(i).padStart(2, "0")}`, "SG", 100 - i));
  const view = logic.viewState(bundle({ insight_cards: ok(rows) }), "SG");
  assert.equal(view.cards.length, 8, "top 8 cards");
  assert.equal(view.cardCount, 10, "total cards in scope kept for the note");
  assert.equal(view.cards[0].headline, "H00");
}

// 5. Headline tie-break: equal severity sorts by headline asc.
{
  const rows = [card("Zeta", "SG", 50), card("Alpha", "SG", 50), card("Mid", "SG", 60)];
  const view = logic.viewState(bundle({ insight_cards: ok(rows) }), "SG");
  assert.deepEqual(view.cards.map((c) => c.headline), ["Mid", "Alpha", "Zeta"], "severity desc, then headline asc");
}

// 6. Null severity = not measured. Postgres DESC puts NULLs first, so the page does too.
{
  const rows = [card("Measured", "SG", 10), card("Unmeasured", "SG", null)];
  const view = logic.viewState(bundle({ insight_cards: ok(rows) }), "SG");
  assert.equal(view.cards[0].headline, "Unmeasured", "NULL severity sorts first under DESC, as the source does");
  assert.equal(view.cards[0].severity_score, null, "null stays null, not zero");
}

// 7. Zero is measured zero: kept as 0, not replaced by null or dropped.
{
  const view = logic.viewState(bundle({ data_quality_by_source: ok([quality("demand_roles", 0, 0, "pass")]) }), "SG");
  assert.equal(view.quality[0].raw_row_count, 0, "zero records stays zero");
  assert.equal(view.quality[0].finding_count, 0, "zero findings stays zero");
}

// 8. Null quality counts stay null for the renderer to label "Not measured".
{
  const view = logic.viewState(bundle({ data_quality_by_source: ok([quality("hr_export", null, null, "warn")]) }), "SG");
  assert.equal(view.state, "ok");
  assert.equal(view.quality[0].raw_row_count, null);
  assert.equal(view.quality[0].finding_count, null);
}

// 9. Empty but ok bindings: no invented rows, fallback answers.
{
  const view = logic.viewState({ insight_cards: ok([]), data_quality_by_source: ok([]), world_requirements: ok([]) }, "SG");
  assert.equal(view.state, "ok");
  assert.equal(view.cards.length, 0);
  assert.equal(view.answers[0].answer, "No approved signal is available.");
  assert.equal(view.answers[1].answer, "Use the highest impact workforce signal.");
  assert.equal(view.answers[2].answer, "Emerging requirements are being tracked.");
  assert.equal(view.answers[3].answer, "No provenance path is available.");
}

// 10. Missing why path: provenance fallback, and an array is joined with "; ".
{
  const view = logic.viewState(bundle({ insight_cards: ok([card("X", "SG", 1, { why_paths: null })]) }), "SG");
  assert.equal(view.answers[3].answer, "No provenance path is available.", "null why path falls back");
  const joined = logic.viewState(bundle({ insight_cards: ok([card("X", "SG", 1, { why_paths: ["a", "b"] })]) }), "SG");
  assert.equal(joined.answers[3].answer, "a; b");
}

// 11. Missing headline or action: source fallbacks apply.
{
  const view = logic.viewState(bundle({ insight_cards: ok([card(null, "SG", 1, { recommended_action: null })]) }), "SG");
  assert.equal(view.answers[0].answer, "No approved signal is available.");
  assert.equal(view.answers[1].answer, "Use the highest impact workforce signal.");
}

// 12. Error states: the page shows an error, not a partial table.
{
  for (const [name, bad, text] of [
    ["insight_cards", { status: "error", records: [], count: 0, truncated: false, limit: 1000 }, "insight_cards binding is error"],
    ["data_quality_by_source", { status: "error", records: [], count: 0, truncated: false, limit: 1000 }, "data_quality_by_source binding is error"],
    ["world_requirements", undefined, "world_requirements binding is missing"],
  ]) {
    const data = bundle({ [name]: bad });
    if (bad === undefined) delete data[name];
    const view = logic.viewState(data, "SG");
    assert.equal(view.state, "error", `${name} error state`);
    assert.ok(view.message.includes(text), `${name} message: ${view.message}`);
  }
}

// 13. Truncated: the source has more than 1,000 rows, so the page refuses to show a partial view.
{
  const truncated = { status: "ok", records: fixture.bindings.insight_cards, count: 1001, truncated: true, limit: 1000 };
  const view = logic.viewState(bundle({ insight_cards: truncated }), "SG");
  assert.equal(view.state, "error");
  assert.ok(view.message.includes("truncated"), view.message);
}

// 14. Malformed rows are rejected, not coerced.
{
  const badNumber = logic.viewState(bundle({ data_quality_by_source: ok([{ ...fixture.bindings.data_quality_by_source[0], raw_row_count: "40" }]) }), "SG");
  assert.equal(badNumber.state, "error", "a string count is rejected");
  const missing = logic.viewState(bundle({ insight_cards: ok([{ headline: "x" }]) }), "SG");
  assert.equal(missing.state, "error", "a card missing severity_score is rejected");
}

// 15. Scope: countries outside SG/SEA are unsupported; sector is not a parameter.
{
  const view = logic.viewState(bundle(), "AU");
  assert.equal(view.state, "unsupported");
  assert.ok(view.message.includes("AU"));
  assert.equal(logic.viewState.length, 2, "viewState takes data and country only");
}

// 16. Refresh: a second payload replaces the first with no stale rows.
{
  const first = logic.viewState(bundle(), "SG");
  const second = logic.viewState(bundle({ insight_cards: ok([card("Only", "SG", 5)]) }), "SG");
  assert.equal(first.cards.length, 3);
  assert.deepEqual(second.cards.map((c) => c.headline), ["Only"], "refresh replaces cards");
}

// 17. Not a write surface: the page has no form submits, no POST, and no mutation calls.
{
  assert.ok(!/<form[\s>]/i.test(html), "no forms");
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|\.post\(|method\s*=\s*["']post/i.test(html), "no network writes");
}

console.log(`internal app checks passed (${htmlPath}, contract ${contract})`);
