import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(here, file), "utf8");
const json = (file) => JSON.parse(read(file));
const plain = (value) => JSON.parse(JSON.stringify(value));
const html = read("pg01_executive_app.html");
const manifest = json("pg01_executive_bindings.json");
const fixture = json("fixtures/pg01_executive.json");

function block(tag, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escaped}["'])[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "i");
  const match = html.match(pattern);
  assert.ok(match, `${tag} ${attribute}=${value} exists`);
  return match[1];
}

const logic = block("script", "id", "pg01-logic");
const view = block("script", "id", "pg01-view");
const elementIds = ["pg01-status", "summary-scope", "summary-attrition", "summary-hiring", "summary-offers", "summary-insights"];
const bindingNames = ["agg_m1_attrition_retention", "agg_m1_competitive_offer", "agg_m1_hiring", "insight_cards", "scope_rollup"];

// Manifest: five bindings, no filters, field names equal column names, 1000-row limit, newest-first sorts.
assert.deepEqual(Object.keys(manifest.bindings).sort(), bindingNames);
for (const [name, binding] of Object.entries(manifest.bindings)) {
  assert.equal(binding.limit, 1000, `${name} keeps the 1000-row limit`);
  assert.equal("filters" in binding, false, `${name} has no filters`);
  for (const [field, column] of Object.entries(binding.fields)) {
    assert.equal(field, column, `${name}.${field} reads the column of the same name`);
  }
}
assert.deepEqual(manifest.bindings.insight_cards.sort, { by: "severity_score", direction: "desc" });
for (const name of ["agg_m1_attrition_retention", "agg_m1_hiring", "agg_m1_competitive_offer"]) {
  assert.deepEqual(manifest.bindings[name].sort, { by: "as_of_date", direction: "desc" }, `${name} sorts newest first`);
}

const logicContext = vm.createContext({});
vm.runInContext(logic, logicContext, { filename: "pg01-logic" });
const { BINDINGS, computeView, formatRate, TRUNCATED_NOTE } = logicContext;
for (const name of bindingNames) {
  assert.deepEqual(
    Object.keys(manifest.bindings[name].fields).sort(),
    [...plain(BINDINGS[name])].sort(),
    `${name}: page BINDINGS equal the manifest fields`,
  );
}

// Static checks on the page source.
assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(logic + view), false, "no HTML sinks or eval");
assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts|https?:\/\//i.test(html), false, "no network calls or remote URLs");
assert.equal(/<script\b[^>]*\bsrc\s*=/i.test(html), false, "no external scripts");
assert.equal(/<(select|input|textarea|button)\b/i.test(html), false, "no filters or controls");
assert.equal(/\bCOUNTRY\b/.test(html), false, "no COUNTRY constant");
assert.equal(/Singapore|Accenture/i.test(html), false, "no client names in the page");
assert.equal((view.match(/agenticos\.onData\(/g) || []).length, 1, "the view subscribes exactly once");
assert.ok(view.includes("agenticos.onData(render)"), "the subscription passes render");
assert.equal(/onReady/.test(html), false, "the page does not use onReady");
for (const id of ["summary", "maturity", "ai-first", ...elementIds]) {
  assert.ok(html.includes(`id="${id}"`), `element ${id} exists in the page`);
}
// Maturity and AI first are not built: their sources are not among the five bindings (see the README).
assert.equal(html.split("Not on this page yet.").length - 1, 2, "maturity and AI first state that they are not on this page yet");
assert.match(html, /<p id="pg01-status"[^>]*\shidden>/, "the bridge error starts hidden in the page");

// Pure logic on the synthetic fixture.
assert.equal(formatRate(0.052), "5.2%", "a ratio of 0.052 shows as 5.2%");
assert.equal(formatRate(0.05), "5.0%", "a ratio of 0.05 shows as 5.0%");
assert.equal(formatRate(null), "–", "a missing rate shows a dash");
assert.equal(formatRate(1.5), "150.0%", "a ratio above 1 is shown, not clamped");

const view0 = plain(computeView(fixture.bindings));

assert.equal(view0.scope.state, "ok");
assert.deepEqual(view0.scope.rows.map((row) => row.label), ["AA · Alpha", "BB · Bravo", "CC · Charlie"]);
assert.equal(view0.scope.rows[0].source, "1,200", "counts use grouping separators");
assert.equal(view0.scope.rows[0].excluded, "300");

const attrition = view0.attrition.groups;
assert.deepEqual(attrition.map((group) => group.label), ["AA · Alpha", "BB · Bravo", "CC · Charlie"]);
assert.equal(attrition[0].asOf, "2026-02-28", "AA uses its newest snapshot");
assert.deepEqual(
  attrition[0].headline,
  { headcount: "900", voluntary: "5.2%", involuntary: "3.1%", kt: "1.1%" },
  "the headline is the Total/Total row, not a sum",
);
assert.equal(attrition[0].breakdown.length, 2, "the Total/Total row is left out of the breakdown");
assert.deepEqual(
  attrition[0].breakdown[0],
  ["Partner one", "Level A", "480", "6.1%", "–", "1.2%"],
  "a numeric string parses and a null shows a dash",
);
assert.equal(attrition[1].headline, null, "BB has no Total/Total row, so no headline is computed");
assert.equal(attrition[1].breakdown.length, 2);
assert.equal(attrition[2].headline.headcount, "200", "CC headline comes from its own Total/Total row");

const hiring = view0.hiring.groups;
assert.deepEqual(hiring.map((group) => group.label), ["AA · Alpha", "BB · Bravo"]);
assert.equal(hiring[0].total, "42 (excludes cells under 5)", "hires add up within the newest snapshot, minus cells under 5");
assert.deepEqual(hiring[0].rows, [
  ["Accepted", "External", "30"],
  ["Accepted", "Internal", "12"],
  ["Accepted", "Unclassified", "<5"],
], "a count under 5 shows as <5");
assert.equal(hiring[1].total, "5", "a count of exactly 5 is shown, with no label");
assert.deepEqual(hiring[1].rows, [["Accepted", "External", "5"]]);
const allSuppressed = plain(fixture.bindings);
allSuppressed.agg_m1_hiring.records.forEach((record) => {
  record.hires = null;
});
const suppressedHiring = plain(computeView(allSuppressed)).hiring.groups;
assert.equal(suppressedHiring[0].total, "– (every cell is under 5)", "a country with no shown cell shows a dash, not 0");

const offers = view0.offers.groups;
assert.equal(offers.length, 1, "offers have one country");
assert.deepEqual(offers[0].rows.map((row) => row[0]), ["Level A", "Level B", "Total"], "Total sorts last");
assert.deepEqual(offers[0].rows[0], ["Level A", "20", "14", "80.0%"]);
assert.deepEqual(offers[0].rows[2], ["Total", "32", "23", "70.0%"], "the Total row is shown, not added to the groups");
assert.equal(offers[0].rows.length, 3, "the older Level B row is left out");

assert.equal(view0.insights.caption, "Showing 8 of 10 cards, highest severity first.");
assert.deepEqual(
  view0.insights.items.map((item) => item.headline),
  ["Insight 2", "Insight 8", "Insight 5", "Insight 0", "Insight 3", "Insight 6", "Insight 4", "Insight 7"],
  "cards rank by severity, with ties broken by headline",
);
assert.match(view0.insights.items[0].meta, /Severity: 9 · Scope: AA$/);

const truncatedData = plain(fixture.bindings);
truncatedData.agg_m1_attrition_retention.truncated = true;
const truncatedView = plain(computeView(truncatedData));
assert.equal(truncatedView.attrition.note, TRUNCATED_NOTE, "a truncated binding carries a note");
assert.equal(view0.attrition.note, "", "a complete binding carries no note");

const degraded = plain(fixture.bindings);
degraded.agg_m1_hiring = { status: "unavailable", records: [], fields: {}, count: 0, truncated: false, limit: 1000 };
degraded.agg_m1_competitive_offer = { status: "ok", records: [], fields: {}, count: 0, truncated: false, limit: 1000 };
delete degraded.insight_cards;
const degradedView = plain(computeView(degraded));
assert.equal(degradedView.hiring.state, "unavailable", "an unavailable binding reads as unavailable");
assert.equal(degradedView.offers.state, "empty", "an ok binding with no rows reads as empty");
assert.equal(degradedView.insights.state, "unavailable", "a binding missing from the data reads as unavailable");
assert.equal(degradedView.attrition.state, "ok", "the other panels still render");
const silent = plain(computeView(undefined));
for (const name of ["scope", "attrition", "hiring", "offers", "insights"]) {
  assert.equal(silent[name].state, "unavailable", `${name} is unavailable when the bridge sends nothing`);
}

// Rendering against a small fake DOM.
class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.className = "";
    this._text = "";
    this.hidden = false;
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join("");
  }
  set textContent(value) {
    this._text = String(value);
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    this.children.splice(this.children.indexOf(child), 1);
    return child;
  }
}

function mount(bridge) {
  const nodes = new Map(elementIds.map((id) => [id, new FakeNode("div")]));
  nodes.get("pg01-status").hidden = true;
  const document = {
    createElement: (tag) => new FakeNode(tag),
    getElementById: (id) => {
      if (!nodes.has(id)) throw new Error(`unknown element ${id}`);
      return nodes.get(id);
    },
  };
  const sandbox = { document };
  if (bridge) sandbox.agenticos = bridge;
  const context = vm.createContext(sandbox);
  vm.runInContext(logic, context, { filename: "pg01-logic" });
  vm.runInContext(view, context, { filename: "pg01-view" });
  return nodes;
}

const listeners = [];
const nodes = mount({ onData: (listener) => listeners.push(listener) });
assert.equal(listeners.length, 1, "the page subscribes exactly once");
const text = (id) => nodes.get(id).textContent;

listeners[0](fixture.bindings);
assert.ok(text("summary-scope").includes("AA · Alpha"), "scope shows the country label");
assert.ok(text("summary-attrition").includes("5.2%"), "attrition shows the formatted rate");
assert.ok(text("summary-attrition").includes("No total row for this date."), "BB shows the missing-total state");
assert.ok(text("summary-hiring").includes("Total hires 42 (excludes cells under 5)"), "hiring shows the shown-cell total with its label");
assert.ok(text("summary-hiring").includes("<5"), "a suppressed cell renders as <5");
assert.ok(text("summary-offers").includes("70.0%"), "offers show the Total row");
assert.ok(text("summary-insights").includes("Showing 8 of 10 cards"), "insights show the top-8 caption");
assert.equal(text("pg01-status"), "", "no bridge error when the bridge works");
assert.equal(nodes.get("pg01-status").hidden, true, "the bridge error stays hidden when the bridge works");

listeners[0](undefined);
assert.ok(text("summary-scope").includes("This data is unavailable for this view."), "unavailable renders as unavailable");
assert.ok(text("summary-insights").includes("This data is unavailable for this view."));

listeners[0](degraded);
assert.ok(text("summary-hiring").includes("This data is unavailable for this view."), "a later refresh replaces earlier output");
assert.ok(text("summary-offers").includes("No rows yet."), "an empty binding renders as empty");
assert.ok(text("summary-attrition").includes("Total headcount 900"), "the other panels still render on refresh");

listeners[0](truncatedData);
assert.ok(text("summary-attrition").includes(TRUNCATED_NOTE), "the truncated note reaches the page");

const noBridge = mount(undefined);
assert.equal(noBridge.get("pg01-status").textContent, "This page needs the BettyOS App data bridge.");
assert.equal(noBridge.get("pg01-status").hidden, false, "the bridge error is shown when the bridge is missing");

console.log("all passed");
