import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(here, file), "utf8");
const json = (file) => JSON.parse(read(file));
const plain = (value) => JSON.parse(JSON.stringify(value));
const html = read("pg01b_maturity_ai_app.html");
const manifest = json("pg01b_maturity_ai_bindings.json");
const fixture = json("fixtures/pg01b_maturity_ai.json");

function block(tag, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escaped}["'])[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "i");
  const match = html.match(pattern);
  assert.ok(match, `${tag} ${attribute}=${value} exists`);
  return match[1];
}

const logic = block("script", "id", "pg01b-logic");
const view = block("script", "id", "pg01b-view");
const elementIds = ["pg01b-status", "maturity-body", "ai-first-body"];
const binding = manifest.bindings.ai_reference;
const fieldNames = Object.keys(binding.fields).sort();
const records = fixture.bindings.ai_reference.records;

// Manifest: one binding, no filters, field names equal column names, 1000-row limit, newest stamp first.
assert.deepEqual(Object.keys(manifest.bindings), ["ai_reference"]);
assert.equal(binding.table, "Betty · agg_m1_ai_reference");
assert.equal(binding.limit, 1000, "the binding keeps the 1000-row limit");
assert.equal("filters" in binding, false, "the binding has no filters");
assert.deepEqual(binding.sort, { by: "refreshed_at", direction: "desc" });
assert.equal(fieldNames.length, 12, "the binding reads twelve fields");
for (const [field, column] of Object.entries(binding.fields)) {
  assert.equal(field, column, `${field} reads the column of the same name`);
}

const logicContext = vm.createContext({});
vm.runInContext(logic, logicContext, { filename: "pg01b-logic" });
const { BINDINGS, computeView, newestRows, formatNumber, flagText, ESTIMATE_NOTE, TRUNCATED_NOTE } = logicContext;
assert.deepEqual(Object.keys(plain(BINDINGS)), ["ai_reference"]);
assert.deepEqual([...plain(BINDINGS.ai_reference)].sort(), fieldNames, "page BINDINGS equal the manifest fields");

// Fixture: synthetic codes only, twelve fields per record, one row from an earlier run.
assert.equal(fixture.bindings.ai_reference.status, "ok");
assert.equal(fixture.bindings.ai_reference.truncated, false);
assert.equal(fixture.bindings.ai_reference.limit, 1000);
for (const record of records) {
  assert.deepEqual(Object.keys(record).sort(), fieldNames, "each record holds the twelve bound fields and no others");
}
assert.deepEqual([...new Set(records.map((r) => r.country_code))].sort(), ["AA", "BB"], "fixture codes are synthetic");
assert.deepEqual(
  records.filter((r) => r.refreshed_at !== "2026-11-14T09:30:00Z").map((r) => r.label),
  ["Dimension retired"],
  "the fixture holds one row from an earlier run",
);

// Static checks on the page source.
assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(logic + view), false, "no HTML sinks or eval");
assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts|https?:\/\//i.test(html), false, "no network calls or remote URLs");
assert.equal(/<script\b[^>]*\bsrc\s*=/i.test(html), false, "no external scripts");
assert.equal(/<(select|input|textarea|button)\b/i.test(html), false, "no filters or controls");
assert.equal(/\bCOUNTRY\b/.test(html), false, "no COUNTRY constant");
assert.equal(/Singapore|Accenture/i.test(html), false, "no client names in the page");
assert.equal((view.match(/agenticos\.onData\(/g) || []).length, 1, "the view subscribes exactly once");
assert.ok(view.includes("agenticos.onData(render)"), "the subscription passes render");
for (const label of new Set(records.map((r) => r.label))) {
  assert.equal(html.includes(label), false, `"${label}" is data, not page text`);
}
for (const id of ["maturity", "ai-first", ...elementIds]) {
  assert.ok(html.includes(`id="${id}"`), `element ${id} exists in the page`);
}
assert.match(html, /<p id="pg01b-status"[^>]*\shidden>/, "the bridge error starts hidden in the page");

// Pure logic: stamps, formatting and the panel contents for the synthetic fixture.
const mixed = plain(newestRows([
  { refreshed_at: "2026-11-07T09:30:00Z", label: "older" },
  { refreshed_at: "2026-11-14T09:30:00Z", label: "newest" },
  { refreshed_at: "2026-11-14T09:30:00+00:00", label: "same instant" },
  { refreshed_at: "not a time", label: "unparsed" },
]));
assert.deepEqual(mixed.map((r) => r.label), ["newest", "same instant"], "only the newest instant survives");

assert.equal(formatNumber(3), "3");
assert.equal(formatNumber("12.5"), "12.5", "a numeric string is shown as a number");
assert.equal(formatNumber(1234.5), "1,234.5", "numbers use grouping separators");
assert.equal(formatNumber("n/a"), "–", "text that is not a number shows a dash");
assert.equal(formatNumber(null), "–", "a missing number shows a dash");
assert.equal(flagText(true), "Yes");
assert.equal(flagText(false), "No");
assert.equal(flagText("true"), "–", "only a real boolean is shown");

const view0 = plain(computeView(fixture.bindings));
assert.equal(view0.maturity.state, "ok");
assert.equal(view0.maturity.note, "", "a complete binding carries no note");
assert.deepEqual(view0.maturity.countries.map((c) => c.code), ["AA", "BB"]);
const [aa, bb] = view0.maturity.countries;
assert.equal(aa.estimate, false, "AA rows are not estimates");
assert.equal(bb.estimate, true, "BB rows are estimates");
assert.deepEqual(aa.dimensions, [
  ["Dimension one", "3", "up", "High", "No"],
  ["Dimension two", "2", "down", "Low", "Yes"],
], "the dimension from an earlier run is left out");
assert.deepEqual(aa.insights.map((insight) => insight.title), ["01 Literacy one", "02 Adoption one", "03 Fluency one"]);
assert.deepEqual(aa.insights[0], {
  title: "01 Literacy one",
  metrics: [["Completions one", "1,200"]],
  bars: [["Bar one", "12%", "12"], ["Bar two", "30%", "30"]],
  items: ["Literacy list one", "Literacy list two"],
});
assert.deepEqual(aa.insights[1], {
  title: "02 Adoption one",
  metrics: [["Users one", "500"]],
  bars: [["Bar three", "40%", "40"]],
  items: ["Adoption list one"],
});
assert.deepEqual(aa.insights[2], { title: "03 Fluency one", metrics: [], bars: [], items: ["Fluency list one"] });
assert.deepEqual(aa.headlines, [
  { label: "What is working", titles: ["Working one"] },
  { label: "What is being fixed", titles: ["Fixing one"] },
]);
assert.deepEqual(aa.steps, [
  ["Step one", "5%", "5", "Dumbbell note one"],
  ["Step two", "46%", "46", "Dumbbell note two"],
]);
assert.deepEqual(aa.programmes, [
  { key: "fluency", matched: true, heading: "Fluency programmes one", rows: [["Programme three", "80"]] },
  {
    key: "literacy",
    matched: true,
    heading: "Literacy programmes one",
    rows: [["Programme one", "300"], ["Programme two", "120"]],
  },
]);
assert.deepEqual(bb.dimensions, [["Dimension one", "4", "flat", "Medium", "No"]]);
assert.deepEqual(bb.insights.map((insight) => insight.title), ["01 Literacy BB"]);
assert.deepEqual(bb.headlines, [{ label: "What is being fixed", titles: ["Fixing BB"] }], "an empty headline is left out");
assert.deepEqual(bb.programmes, [
  { key: "fluency", matched: false, heading: "", rows: [["Programme fluency BB", "40"]] },
  { key: "literacy", matched: true, heading: "Literacy programmes BB", rows: [["Programme BB", "90"]] },
], "a programme with no matching column is kept and marked unmatched");
assert.equal(JSON.stringify(view0).includes("Dimension retired"), false, "the earlier-run row never reaches the view");

assert.deepEqual(view0.aiFirst.countries.map((c) => c.code), ["AA", "BB"]);
assert.deepEqual(view0.aiFirst.countries[0].statements, [
  ["1", "Statement one question?", "Dimension area one", "betty_metric_one", "72", "Yes", "both"],
  ["2", "Statement two question?", "Dimension area two", "betty_metric_two", "55", "No", "int"],
]);
assert.deepEqual(view0.aiFirst.countries[1].statements, [], "BB has no statements yet");
assert.equal(view0.aiFirst.countries[1].estimate, true);

const silent = plain(computeView(undefined));
assert.equal(silent.maturity.state, "unavailable", "the maturity panel is unavailable when the bridge sends nothing");
assert.equal(silent.aiFirst.state, "unavailable");
const failed = plain(computeView({ ai_reference: { status: "error", records: [], truncated: false, limit: 1000 } }));
assert.equal(failed.maturity.state, "unavailable", "a failed binding reads as unavailable");
const none = plain(computeView({ ai_reference: { status: "ok", records: [], truncated: false, limit: 1000 } }));
assert.equal(none.maturity.state, "empty", "an ok binding with no rows reads as empty");
assert.equal(none.aiFirst.state, "empty");

const truncatedData = plain(fixture.bindings);
truncatedData.ai_reference.truncated = true;
const truncatedView = plain(computeView(truncatedData));
assert.equal(truncatedView.maturity.note, TRUNCATED_NOTE, "a truncated binding carries a note");
assert.equal(truncatedView.aiFirst.note, TRUNCATED_NOTE);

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
  nodes.get("pg01b-status").hidden = true;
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
  vm.runInContext(logic, context, { filename: "pg01b-logic" });
  vm.runInContext(view, context, { filename: "pg01b-view" });
  return nodes;
}

const listeners = [];
const nodes = mount({ onData: (listener) => listeners.push(listener) });
assert.equal(listeners.length, 1, "the page subscribes exactly once");
const text = (id) => nodes.get(id).textContent;
const count = (id, phrase) => text(id).split(phrase).length - 1;

listeners[0](fixture.bindings);
assert.ok(text("maturity-body").includes("Country AA"), "AA gets its own section");
assert.ok(text("maturity-body").includes("Country BB"), "BB gets its own section");
assert.ok(text("maturity-body").includes("What is being fixed"), "headlines show their readable labels");
assert.equal(text("maturity-body").includes("Dimension retired"), false, "the earlier-run row is not shown");
assert.equal(count("maturity-body", ESTIMATE_NOTE), 1, "the estimate note shows once, for BB");
assert.equal(count("ai-first-body", ESTIMATE_NOTE), 1, "the estimate note shows once, for BB");
assert.ok(text("maturity-body").includes("Programmes with no matching column"), "BB's unmatched programme has its own heading");
assert.ok(text("maturity-body").includes("Programme fluency BB"), "the unmatched programme rows are shown");
assert.ok(text("ai-first-body").includes("Statement one question?"), "AI first lists the statements");
assert.ok(text("ai-first-body").includes("No rows yet."), "BB shows the empty state for AI first");
assert.equal(text("pg01b-status"), "", "no bridge error when the bridge works");
assert.equal(nodes.get("pg01b-status").hidden, true, "the bridge error stays hidden when the bridge works");

listeners[0](undefined);
assert.ok(text("maturity-body").includes("This data is unavailable for this view."), "unavailable renders as unavailable");
assert.equal(text("maturity-body").includes("Dimension one"), false, "a later refresh clears the earlier rows");
assert.ok(text("ai-first-body").includes("This data is unavailable for this view."));

listeners[0]({ ai_reference: { status: "ok", records: [], truncated: false, limit: 1000 } });
assert.ok(text("maturity-body").includes("No rows yet."), "an empty binding renders as empty");

listeners[0](truncatedData);
assert.ok(text("maturity-body").includes(TRUNCATED_NOTE), "the truncated note reaches the maturity panel");
assert.ok(text("ai-first-body").includes(TRUNCATED_NOTE), "the truncated note reaches the AI first panel");

const noBridge = mount(undefined);
assert.equal(noBridge.get("pg01b-status").textContent, "This page needs the BettyOS App data bridge.");
assert.equal(noBridge.get("pg01b-status").hidden, false, "the bridge error is shown when the bridge is missing");
const bridgeWithoutOnData = mount({});
assert.equal(bridgeWithoutOnData.get("pg01b-status").hidden, false, "a bridge without onData counts as missing");

console.log("all passed");
