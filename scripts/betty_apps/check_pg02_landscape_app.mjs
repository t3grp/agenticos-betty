import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(here, file), "utf8");
const json = (file) => JSON.parse(read(file));
const plain = (value) => JSON.parse(JSON.stringify(value));
const html = read("pg02_landscape_app.html");
const manifest = json("pg02_landscape_bindings.json");
const fixture = json("fixtures/pg02_landscape.json");
const bindingNames = [
  "agg_dashboard_metrics_by_sector",
  "agg_job_family_structure",
  "agg_landscape_composition",
  "dashboard_country_count_rollup",
  "dashboard_service_line_mix_rollup",
];

function block(tag, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escaped}["'])[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "i");
  const match = html.match(pattern);
  assert.ok(match, `${tag} ${attribute}=${value} exists`);
  return match[1];
}

const logic = block("script", "id", "pg02-logic");
const view = block("script", "id", "pg02-view");
const elementIds = [
  "pg02-status", "country-note", "service-note", "metrics-note", "composition-note", "job-note",
  "country-totals", "service-lines", "sector-metrics", "composition-groups", "job-groups",
];

assert.deepEqual(Object.keys(manifest.bindings).sort(), bindingNames, "the page has exactly the five PG02 bindings");
assert.ok(Object.keys(manifest.bindings).length <= 5, "the page stays within the binding cap");
for (const [name, binding] of Object.entries(manifest.bindings)) {
  assert.equal(binding.table, `Betty · ${name}`, `${name} names its source table`);
  assert.equal(binding.limit, 1000, `${name} keeps the 1000-row limit`);
  assert.equal("filters" in binding, false, `${name} has no filters`);
  for (const [field, column] of Object.entries(binding.fields)) {
    assert.equal(field, column, `${name}.${field} reads the same query output column`);
  }
}

const logicContext = vm.createContext({});
vm.runInContext(logic, logicContext, { filename: "pg02-logic" });
const { BINDINGS, computeView, formatCount, formatShare, TRUNCATED_NOTE } = logicContext;
for (const name of bindingNames) {
  assert.deepEqual(
    Object.keys(manifest.bindings[name].fields).sort(),
    [...plain(BINDINGS[name])].sort(),
    `${name}: page BINDINGS match the manifest`,
  );
}

assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(logic + view), false, "no HTML sinks or eval");
assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts|https?:\/\//i.test(html), false, "the page has no network calls or remote URLs");
assert.equal(/<script\b[^>]*\bsrc\s*=/i.test(html), false, "the page has no external scripts");
assert.equal(/<(select|input|textarea|button)\b/i.test(html), false, "the page has no filters or controls");
assert.equal(/Singapore|Accenture/i.test(html), false, "the page has no client names");
assert.equal((view.match(/agenticos\.onData\(/g) || []).length, 1, "the page subscribes once");
assert.ok(view.includes("agenticos.onData(render)"), "the bridge passes data to render");
assert.match(html, /<p id="pg02-status"[^>]*\shidden>/, "the bridge error starts hidden");
for (const id of ["overview", "composition", "job-families", ...elementIds]) {
  assert.ok(html.includes(`id="${id}"`), `element ${id} exists`);
}

assert.equal(formatCount(null), "<5", "a count suppressed from an underlying count of four shows <5");
assert.equal(formatCount(4), "<5", "a count of four shows <5");
assert.equal(formatCount(5), "5", "a count of five shows as 5");
assert.equal(formatCount(14), "14", "a larger count is shown");
assert.equal(formatCount(0), "0", "a returned zero stays zero");
assert.equal(formatShare(null), "Hidden", "a null share shows Hidden");
assert.equal(formatShare(64), "64%", "query shares are percentage points");
assert.equal(formatCount(Number.NaN), "–", "invalid numbers never render as NaN");
assert.equal(logicContext.jobCount(24, false), "24", "a complete total has no partial label");
assert.equal(logicContext.jobCount(null, true), "Hidden (partial)", "a partial null remains hidden and labelled");

const view0 = plain(computeView(fixture.bindings));
assert.equal(view0.countries.records[0].headcount, null, "the fixture keeps a suppressed count null as returned by SQL");
assert.equal(view0.countries.records[1].headcount, 14);
assert.equal(view0.services.groups[0].rows[0].headcount, null);
assert.equal(view0.composition.groups.find((group) => group.country === "AA" && group.sector === "mnc").serviceRows.length, 0, "empty nested arrays stay empty");

const complete = view0.jobs.groups.find((group) => group.country === "AA" && group.sector === "all");
assert.equal(complete.partial, false);
assert.deepEqual(complete.totals, [
  ["Visible total", "24"],
  ["Other job-family groups", "0"],
  ["Other job families", "0"],
  ["Other job profiles", "0"],
], "complete job-family values remain the query numbers, including real zeroes");
assert.deepEqual(complete.groupLinks, [{ source: "Synthetic group one", target: "Synthetic family one", count: 8 }]);
assert.deepEqual(complete.profileLinks, [{ source: "Synthetic family one", target: "Synthetic profile one", count: 7 }]);

const partial = view0.jobs.groups.find((group) => group.country === "AA" && group.sector === "hps");
assert.deepEqual(partial.totals, [
  ["Visible total", "Hidden (partial)"],
  ["Other job-family groups", "Hidden (partial)"],
  ["Other job families", "Hidden (partial)"],
  ["Other job profiles", "5 (partial)"],
], "partial totals and Other counts carry the partial label without inferring hidden values");

const empty = plain(fixture.bindings);
empty.agg_dashboard_metrics_by_sector.records = [];
empty.agg_job_family_structure.records = [];
empty.agg_landscape_composition.records = [];
empty.dashboard_country_count_rollup.records = [];
empty.dashboard_service_line_mix_rollup.records = [];
const emptyView = plain(computeView(empty));
for (const panel of Object.values(emptyView)) assert.equal(panel.state, "empty", "empty binding arrays stay empty");
assert.equal(plain(computeView(undefined)).jobs.state, "unavailable", "missing bridge data is unavailable");

const truncated = plain(fixture.bindings);
truncated.dashboard_country_count_rollup.truncated = true;
assert.equal(plain(computeView(truncated)).countries.note, TRUNCATED_NOTE, "a truncated binding shows a note");

class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.className = "";
    this._text = "";
    this.hidden = false;
  }
  get firstChild() { return this.children[0] ?? null; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
  set textContent(value) { this._text = String(value); }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); return child; }
}

function mount(bridge) {
  const nodes = new Map(elementIds.map((id) => [id, new FakeNode("div")]));
  nodes.get("pg02-status").hidden = true;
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
  vm.runInContext(logic, context, { filename: "pg02-logic" });
  vm.runInContext(view, context, { filename: "pg02-view" });
  return nodes;
}

const listeners = [];
const nodes = mount({ onData: (listener) => listeners.push(listener) });
assert.equal(listeners.length, 1, "the page subscribes exactly once");
const text = (id) => nodes.get(id).textContent;
listeners[0](fixture.bindings);
assert.ok(text("country-totals").includes("<5"), "suppressed country headcount renders <5");
assert.ok(text("country-totals").includes("Hidden"), "suppressed country share renders Hidden");
assert.ok(text("country-totals").includes("14"), "visible country headcount renders");
assert.ok(text("sector-metrics").includes("Skills"), "metrics render by sector");
assert.ok(text("sector-metrics").includes("<5"), "a suppressed metric count renders <5");
assert.ok(text("composition-groups").includes("Synthetic service line one"), "composition uses synthetic labels");
assert.ok(text("job-groups").includes("Hidden (partial)"), "partial hidden totals render as Hidden (partial)");
assert.ok(text("job-groups").includes("Visible total24"), "complete job-family totals retain query values");
assert.ok(text("job-groups").includes("Other job-family groups0"), "a query zero stays visible");
const firstJobGroup = nodes.get("job-groups").children[0];
assert.equal(firstJobGroup.children[0].textContent, "AA · All sectors", "job-family groups sort by country and sector");
assert.equal(firstJobGroup.children[1].children[0].textContent.includes("(partial)"), false, "a complete slice has no partial label");
assert.equal(text("pg02-status"), "", "the bridge has no error when present");

listeners[0](empty);
for (const id of ["country-totals", "service-lines", "sector-metrics", "composition-groups", "job-groups"]) {
  assert.ok(text(id).includes("No rows yet."), `${id} renders an empty state`);
}

const noBridge = mount(undefined);
assert.equal(noBridge.get("pg02-status").textContent, "This page needs the BettyOS App data bridge.");
assert.equal(noBridge.get("pg02-status").hidden, false, "the bridge error appears when the bridge is missing");

const hostile = plain(fixture.bindings);
hostile.dashboard_country_count_rollup.records[0].country = "<img src=x onerror=alert(1)>";
const hostileNodes = mount({ onData: (listener) => listener(hostile) });
assert.ok(hostileNodes.get("country-totals").textContent.includes("<img src=x onerror=alert(1)>"), "untrusted text is inserted as text");

console.log("all passed");
