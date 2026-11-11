// Callback and static checks for the Source Controls App (/internal), against the FINAL #56 batch 2 contract.
// Usage: node check_internal_app.mjs [contract-dir] [html-path]
//   contract-dir: a checkout of the FINAL #56 batch 2 contract (betty_apps/batch2_bindings.json,
//                 betty_apps/fixtures/batch2.json). Defaults to .contract-5f73bd77 beside the repo root.
//   html-path:    the page to check. Defaults to internal_app.html beside this file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const contract = resolve(process.argv[2] || join(here, "..", "..", ".contract-5f73bd77"));
const htmlPath = resolve(process.argv[3] || join(here, "internal_app.html"));
const html = readFileSync(htmlPath, "utf8");
const manifest = JSON.parse(readFileSync(join(contract, "betty_apps", "batch2_bindings.json"), "utf8"));
const fixture = JSON.parse(readFileSync(join(contract, "betty_apps", "fixtures", "batch2.json"), "utf8"));

const block = html.match(/<script id="view-logic">([\s\S]*?)<\/script>/);
assert.ok(block, "view-logic block exists");
const logic = {};
vm.runInNewContext(block[1], logic);

// 0. Manifest: the page binds exactly the five contract bindings of the internal App, each with the same table, fields, filters and limit.
const INTERNAL = manifest.apps.internal;
assert.equal(INTERNAL.length, 5, "internal App has five contract bindings");
assert.deepEqual(Object.keys(logic.BINDINGS).sort(), [...INTERNAL].sort(), "page binds exactly the five internal bindings");
assert.ok(INTERNAL.length <= 5, "at most five bindings per App");
for (const name of INTERNAL) {
  const binding = manifest.bindings[name];
  const page = logic.BINDINGS[name];
  assert.ok(binding, `${name} exists in the manifest`);
  assert.equal(page.table, binding.table, `${name} table matches the manifest`);
  assert.deepEqual(Object.keys(page.fields).sort(), Object.keys(binding.fields).sort(), `${name} fields match the manifest`);
  assert.equal(binding.limit, 1000, `${name} manifest limit is 1000`);
  assert.equal(page.limit, 1000, `${name} page limit is 1000`);
  // vm objects come from another realm, so compare JSON copies.
  const plain = (value) => JSON.parse(JSON.stringify(value ?? null));
  assert.deepEqual(plain(page.filters), plain(binding.filters ?? null), `${name} filters match the manifest`);
  assert.deepEqual(plain(page.sort), plain(binding.sort), `${name} sort matches the manifest`);
}

// Binding results as the App bridge delivers them.
const ok = (records) => ({ status: "ok", records, count: records.length, truncated: false, limit: 1000 });
const fx = (name) => fixture.bindings[name];
const bundle = (overrides = {}) => ({
  insight_cards: ok(fx("insight_cards")),
  data_quality_by_source: ok(fx("data_quality_by_source")),
  world_requirements: ok(fx("world_requirements")),
  insight_provenance: ok(fx("insight_provenance")),
  source_freshness: ok(fx("source_freshness")),
  ...overrides,
});
const card = (headline, scope, severity, extra = {}) => ({
  country_scope: scope, headline, evidence_summary: "e", recommended_action: "a", confidence_label: "High",
  validation_status: "Validated", rbac_scope: scope, why_paths: `why-${headline}`, severity_score: severity, ...extra,
});
const req = (scope, skill, priority) => ({ country_scope: scope, skill_requirement_id: skill, skill_name: skill, priority_level: priority, time_horizon: "Y2030", source_type: "Analyst" });
const quality = (family, rows, findings, status) => ({ source_family: family, raw_row_count: rows, finding_count: findings, quality_status: status });
const link = (rank, seq, scope, order, extra = {}) => ({
  card_rank: rank, link_seq: seq, country_scope: scope, headline: `H${rank}`, link_order: order, has_link: true,
  evidence_type: "source_row", why_path: `why-${rank}-${seq}`, source_table: "t", transformation_name: "x",
  validation_status: "validated", source_file_id: "F1", source_family: "ddss_workbook", source_resolved: true, ...extra,
});
const fresh = (family, date, ingested) => ({ source_family: family, source_file_count: 1, raw_row_count: 1, files_without_snapshot_date: 0, latest_snapshot_date: date, latest_ingested_at: ingested });

// 1. Fixture, SG: source order and scope for cards and answers.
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

// 2. SEA scope: only SEA cards; SEA requirements only.
{
  const view = logic.viewState(bundle(), "SEA");
  assert.equal(view.state, "ok");
  assert.deepEqual(view.cards.map((c) => c.country_scope), ["SEA"], "SEA shows SEA cards only");
  assert.equal(view.answers[0].answer, "Data gap");
  assert.deepEqual(view.requirements.map((r) => r.skill_name), ["Data"], "SEA scope returns SEA requirements only (source: scope = 'SEA')");
}

// 3. Quality and freshness are source-wide: identical for SG and SEA.
{
  const sg = logic.viewState(bundle(), "SG");
  const sea = logic.viewState(bundle(), "SEA");
  assert.deepEqual(sg.quality, sea.quality, "quality does not change with country");
  assert.deepEqual(sg.freshness, sea.freshness, "freshness does not change with country");
  assert.equal(sg.quality.length, 4);
}

// 4. Top 8 and the count of more: 10 SG cards -> 8 shown, 10 kept for the note.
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

// 6. Null severity sorts first under DESC, as Postgres does; null stays null.
{
  const rows = [card("Measured", "SG", 10), card("Unmeasured", "SG", null)];
  const view = logic.viewState(bundle({ insight_cards: ok(rows) }), "SG");
  assert.equal(view.cards[0].headline, "Unmeasured", "NULL severity sorts first under DESC");
  assert.equal(view.cards[0].severity_score, null, "null stays null, not zero");
}

// 7. Zero is measured zero: kept as 0.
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
  const empty = ok([]);
  const view = logic.viewState({ insight_cards: empty, data_quality_by_source: empty, world_requirements: empty, insight_provenance: empty, source_freshness: empty }, "SG");
  assert.equal(view.state, "ok");
  assert.equal(view.cards.length, 0);
  assert.equal(view.provenance.length, 0, "no provenance rows invented");
  assert.equal(view.answers[0].answer, "No approved signal is available.");
  assert.equal(view.answers[1].answer, "Use the highest impact workforce signal.");
  assert.equal(view.answers[2].answer, "Emerging requirements are being tracked.");
  assert.equal(view.answers[3].answer, "No provenance path is available.");
}

// 10. Missing why path on a card: the source fallback; an array is joined with "; ".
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

// 12. Duplicate link_order: two links with the same order are both visible, in link_seq order.
{
  const view = logic.viewState(bundle(), "SG");
  const card1 = view.provenance.filter((r) => r.card_rank === 1);
  assert.deepEqual(card1.map((r) => r.link_seq), [1, 2, 3], "card 1 links are in link_seq order");
  assert.deepEqual(card1.map((r) => r.link_order), [1, 2, 2], "fixture has duplicate link_order 2");
  assert.deepEqual(card1.map((r) => r.why_path), ["why-1", "why-1b", "why-1c"], "both duplicate-order links keep their own paths");
  assert.equal(view.provenance.length, 5, "all five approved links for SG and SEA are kept, not deduplicated");
}

// 13. Duplicate link_order inside a synthetic card: both rows survive, sorted by link_seq even if input is shuffled.
{
  const rows = [
    link(1, 3, "SG", 2, { why_path: "third" }),
    link(1, 2, "SG", 2, { why_path: "second" }),
    link(1, 1, "SG", 1, { why_path: "first" }),
  ];
  const view = logic.viewState(bundle({ insight_provenance: ok(rows) }), "SG");
  assert.deepEqual(view.provenance.map((r) => r.why_path), ["first", "second", "third"], "two links with link_order 2 both visible, ordered by link_seq");
}

// 14. Provenance scope: SG shows SG and SEA links; SEA shows SEA links only.
{
  const sg = logic.viewState(bundle(), "SG");
  const sea = logic.viewState(bundle(), "SEA");
  assert.ok(sg.provenance.some((r) => r.country_scope === "SEA"), "SG includes SEA links");
  assert.deepEqual(sea.provenance.map((r) => r.country_scope), ["SEA"], "SEA shows SEA links only");
}

// 15. A card with no link: one row with has_link false and null link fields. The page says "No link recorded" and invents no path.
{
  const noLink = { card_rank: 2, link_seq: 0, country_scope: "SG", headline: "No link", link_order: null, has_link: false,
    evidence_type: null, why_path: null, source_table: null, transformation_name: null, validation_status: null,
    source_file_id: null, source_family: null, source_resolved: false };
  const view = logic.viewState(bundle({ insight_provenance: ok([noLink]) }), "SG");
  assert.equal(view.state, "ok", "a no-link row is valid");
  assert.equal(view.provenance[0].why_path, null, "missing why_path stays null, not a synthetic path");
  assert.equal(view.provenance[0].source_file_id, null, "missing source file stays null");
  assert.equal(logic.linkLabel(view.provenance[0]), "No link recorded");
}

// 16. An unresolved source is "Source not found", not a path.
{
  const view = logic.viewState(bundle(), "SG");
  const unresolved = view.provenance.find((r) => r.card_rank === 4);
  assert.equal(unresolved.source_resolved, false);
  assert.equal(logic.linkLabel(unresolved), "Source not found");
  assert.equal(logic.linkLabel(view.provenance[0]), "Source found");
}

// 17. Real timestamp vs real null: a recorded timestamp is shown as recorded; null is "Not recorded"; the current time is never used.
{
  assert.equal(logic.dateLabel("2026-11-05T08:00:00Z"), "2026-11-05 08:00:00 UTC", "real timestamp shown as recorded");
  assert.equal(logic.dateLabel(null), "Not recorded", "null is not recorded, not a made-up time");
  assert.equal(logic.dateLabel(undefined), "Not recorded");
  assert.equal(logic.dateLabel(""), "Not recorded");
  const view = logic.viewState(bundle(), "SG");
  const manual = view.freshness.find((r) => r.source_family === "manual_upload");
  assert.equal(manual.latest_snapshot_date, null, "manual upload has no recorded snapshot date");
  assert.equal(logic.dateLabel(manual.latest_snapshot_date), "Not recorded");
  assert.equal(logic.dateLabel(manual.latest_ingested_at), "2026-11-02 10:00:00 UTC", "ingested time is kept as recorded");
  const ddss = view.freshness.find((r) => r.source_family === "ddss_workbook");
  assert.equal(logic.dateLabel(ddss.latest_snapshot_date), "2026-11-03", "snapshot date kept as recorded");
}

// 18. Freshness: a null ingested time is kept null too, and a number in a date field is rejected.
{
  const view = logic.viewState(bundle({ source_freshness: ok([fresh("x", null, null)]) }), "SG");
  assert.equal(view.state, "ok");
  assert.equal(view.freshness[0].latest_ingested_at, null, "null ingested time stays null");
  const bad = logic.viewState(bundle({ source_freshness: ok([fresh("x", 20261105, null)]) }), "SG");
  assert.equal(bad.state, "error", "a numeric date is rejected, not coerced");
}

// 19. Error states: the page shows an error, not a partial view, for each of the five bindings.
{
  const names = INTERNAL;
  for (const name of names) {
    const bad = { status: "error", records: [], count: 0, truncated: false, limit: 1000 };
    const view = logic.viewState(bundle({ [name]: bad }), "SG");
    assert.equal(view.state, "error", `${name} error state`);
    assert.ok(view.message.includes(`${name} binding is error`), `${name} message: ${view.message}`);
  }
  const missing = bundle();
  delete missing.insight_provenance;
  const view = logic.viewState(missing, "SG");
  assert.equal(view.state, "error");
  assert.ok(view.message.includes("insight_provenance binding is missing"), view.message);
}

// 20. Truncated: a binding at its limit is an error, not a partial view.
{
  const truncated = { status: "ok", records: fx("insight_provenance"), count: 1001, truncated: true, limit: 1000 };
  const view = logic.viewState(bundle({ insight_provenance: truncated }), "SG");
  assert.equal(view.state, "error");
  assert.ok(view.message.includes("truncated"), view.message);
}

// 21. Malformed rows are rejected, not coerced.
{
  const badNumber = logic.viewState(bundle({ data_quality_by_source: ok([{ ...fx("data_quality_by_source")[0], raw_row_count: "40" }]) }), "SG");
  assert.equal(badNumber.state, "error", "a string count is rejected");
  const missingCard = logic.viewState(bundle({ insight_cards: ok([{ headline: "x" }]) }), "SG");
  assert.equal(missingCard.state, "error", "a card missing severity_score is rejected");
  const badRank = logic.viewState(bundle({ insight_provenance: ok([{ ...fx("insight_provenance")[0], card_rank: "1" }]) }), "SG");
  assert.equal(badRank.state, "error", "a string card_rank is rejected");
  const badSeq = logic.viewState(bundle({ insight_provenance: ok([{ ...fx("insight_provenance")[0], link_seq: undefined }]) }), "SG");
  assert.equal(badSeq.state, "error", "a link row missing link_seq is rejected");
  const badFlag = logic.viewState(bundle({ insight_provenance: ok([{ ...fx("insight_provenance")[0], has_link: "true" }]) }), "SG");
  assert.equal(badFlag.state, "error", "has_link must be true or false");
}

// 22. Scope: countries outside SG/SEA are unsupported; sector is not a parameter.
{
  const view = logic.viewState(bundle(), "AU");
  assert.equal(view.state, "unsupported");
  assert.ok(view.message.includes("AU"));
  assert.equal(logic.viewState.length, 2, "viewState takes data and country only");
}

// 23. Refresh: a second payload replaces the first, with no stale rows.
{
  const second = logic.viewState(bundle({ insight_cards: ok([card("Only", "SG", 5)]), insight_provenance: ok([]) }), "SG");
  assert.deepEqual(second.cards.map((c) => c.headline), ["Only"], "refresh replaces cards");
  assert.equal(second.provenance.length, 0, "refresh replaces provenance");
}

// 24. Requirements: top six, SG before SEA, priority asc.
{
  const rows = [req("SEA", "S1", 1), req("SG", "S2", 3), req("SG", "S3", 1), req("SG", "S4", 2), req("SG", "S5", 4), req("SG", "S6", 5), req("SG", "S7", 6), req("SG", "S8", 7)];
  const view = logic.viewState(bundle({ world_requirements: ok(rows) }), "SG");
  assert.equal(view.requirements.length, 6, "top six requirements");
  assert.deepEqual(view.requirements.map((r) => r.skill_name), ["S3", "S4", "S2", "S5", "S6", "S7"], "SG first, priority asc");
}

// 25. Static checks: no write surface, no network, no clock, containment and accessible scroll.
{
  assert.ok(!/<form[\s>]/i.test(html), "no forms");
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|\.post\(|method\s*=\s*["']post/i.test(html), "no network writes");
  assert.ok(!/Date\.now|new Date\(|\bnow\(\)/.test(html), "no clock: no current time is ever shown");

  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const withoutSrOnly = css.replace(/\.internal-visually-hidden\s*\{[^}]*\}/, "");
  assert.ok(!/overflow\s*:\s*hidden/.test(withoutSrOnly), "no overflow hidden on content (only the screen-reader-only helper)");
  assert.match(css, /\.internal-table-wrap\s*\{[^}]*overflow-x:\s*auto/, "wide tables scroll in their wrapper");

  const wraps = html.match(/<div id="[a-z-]+" class="internal-table-wrap"[^>]*>/g) || [];
  assert.equal(wraps.length, 5, "five table wrappers");
  for (const wrap of wraps) {
    assert.ok(/tabindex="0"/.test(wrap), `wrapper is keyboard focusable: ${wrap}`);
    assert.ok(/role="region"/.test(wrap), `wrapper is a region: ${wrap}`);
    assert.ok(/aria-label="[^"]+"/.test(wrap), `wrapper has a label: ${wrap}`);
  }
  for (const id of ["card-head", "provenance-head", "quality-head", "freshness-head", "requirement-head"]) {
    assert.ok(html.includes(`id="${id}"`), `${id} header exists`);
  }
}

console.log(`internal app checks passed (${htmlPath}, contract ${contract})`);
