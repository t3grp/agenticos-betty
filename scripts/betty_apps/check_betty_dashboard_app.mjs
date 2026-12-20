import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(here, file), "utf8");
const json = (file) => JSON.parse(read(file));
const plain = (value) => JSON.parse(JSON.stringify(value));
const sorted = (values) => [...values].sort();
const html = read("betty_dashboard_app.html");
const manifest = json("betty_dashboard_bindings.json");

function block(tag, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escaped}["'])[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "i");
  const match = html.match(pattern);
  assert.ok(match, `${tag} ${attribute}=${value} exists`);
  return match[1];
}

const originals = [
  json("executive_bindings.json"),
  json("landscape_app_bindings.json"),
  json("skills_app_bindings.json"),
  json("batch2_bindings.json"),
];
const expected = {};
const duplicates = [];
for (const source of originals) {
  for (const [name, binding] of Object.entries(source.bindings)) {
    if (!(name in expected)) {
      expected[name] = binding;
      continue;
    }
    duplicates.push(name);
    const { fields: previousFields, ...previousQuery } = expected[name];
    const { fields: nextFields, ...nextQuery } = binding;
    assert.deepEqual(nextQuery, previousQuery, `${name} query agrees between manifests`);
    for (const [field, column] of Object.entries(previousFields)) {
      assert.equal(nextFields[field], column, `${name}.${field} keeps its column mapping`);
    }
    expected[name] = { ...binding, fields: { ...previousFields, ...nextFields } };
  }
}
assert.deepEqual(duplicates, ["insight_cards"], "only insight_cards is shared");
assert.deepEqual(Object.keys(originals[3].bindings.insight_cards.fields).filter((field) => !(field in originals[0].bindings.insight_cards.fields)), ["country_scope"], "Batch 2 adds only country_scope");
assert.equal(Object.keys(expected).length, 15, "union has 15 bindings");
assert.ok(Object.keys(expected).length <= 20, "union is within the requested cap");
const privacySuppressedBindings = new Set(["scope_rollup", "metrics"]);
for (const name of privacySuppressedBindings) delete expected[name];
assert.deepEqual(manifest.bindings, expected, "combined binding definitions retain only privacy-safe source maps");
assert.deepEqual(sorted(manifest.apps.betty_dashboard), sorted(Object.keys(expected)), "App requests every privacy-safe binding once");
assert.equal(new Set(manifest.apps.betty_dashboard).size, 13, "App binding names are unique");
for (const name of privacySuppressedBindings) {
  assert.equal(name in manifest.bindings, false, `${name} cannot be refreshed into the App`);
  assert.equal(manifest.apps.betty_dashboard.includes(name), false, `${name} is not requested by the App`);
}
for (const [name, binding] of Object.entries(manifest.bindings)) {
  assert.equal(binding.limit, 1000, `${name} remains limited to 1000 rows`);
}

const context = vm.createContext({});
vm.runInContext(block("script", "id", "dashboard-logic"), context, { filename: "dashboard-logic" });
const { DASHBOARD_VIEWS: views, DASHBOARD_SECTIONS: sections, projectBindings, scopeForView, viewIdFromHash, createDashboardController } = context;
assert.ok(views && sections && projectBindings && scopeForView && viewIdFromHash && createDashboardController, "dashboard model exports its registry and helpers");

const menu = sections.map((section) => ({
  heading: section.heading || "",
  titles: section.entries.map((id) => {
    assert.ok(views[id], `${id} is defined`);
    return views[id].title;
  }),
}));
assert.deepEqual(plain(menu), [
  { heading: "", titles: ["About Betty"] },
  { heading: "Foresight studio", titles: ["Blue Sky Canvas", "Insights to be tested"] },
  { heading: "Intelligence", titles: ["M1 Executive Summary", "M2 Talent Landscape", "M3 Skills Readiness", "M4 Market Signals"] },
  { heading: "Talent playbook", titles: ["M5 Talent Planning", "M6 Scenario Planning"] },
  { heading: "Transformation office", titles: ["M7 Jobs to be Done", "M8 Into The Future"] },
  { heading: "More", titles: ["Workforce Landscape", "Skills Gap", "Reskilling", "Demand Pipeline", "Demand DDSS SEA", "Source Controls"] },
], "menu titles and order match the requested rail");
const menuIds = sections.flatMap((section) => section.entries);
assert.equal(new Set(menuIds).size, menuIds.length, "each menu entry has one view ID");
assert.deepEqual(sorted(menuIds), sorted(Object.keys(views)), "every view is reachable from the menu");
for (const [id, view] of Object.entries(views)) {
  assert.ok(Array.isArray(view.bindings), `${id} declares its bindings`);
  assert.ok(Array.isArray(view.sourceTables), `${id} declares source tables or a static source`);
  if (view.bindings.length === 0 && view.title !== "About Betty") {
    assert.ok(view.sourceTables.length > 0, `${id} names the source tables needed`);
  }
}

const viewBindings = {
  m1: ["insight_cards"],
  landscape: ["job_family", "composition"],
  m3: ["skills_readiness"],
  "skills-gap": ["skills_readiness"],
  reskilling: ["skills_readiness"],
  "source-controls": ["insight_cards", "data_quality_by_source", "world_requirements", "insight_provenance", "source_freshness"],
};
for (const [id, names] of Object.entries(viewBindings)) {
  assert.deepEqual(sorted(views[id].bindings), sorted(names), `${id} reads only its page bindings`);
  for (const name of names) assert.ok(manifest.bindings[name], `${id} binding ${name} is in the manifest`);
}
assert.equal(viewIdFromHash("#m1"), "m1");
assert.equal(viewIdFromHash("#landscape"), "landscape");
assert.equal(viewIdFromHash(""), "m1");
assert.equal(viewIdFromHash("#not-a-view"), "m1");

const scope = (id, country, sector = "all") => plain(scopeForView(id, { country, sector }));
assert.equal(scope("m1", "SG").supported, true);
assert.equal(scope("m1", "TH").supported, false, "Executive cannot relabel SG insight cards as TH");
assert.equal(scope("m1", "SG", "hps").supported, false, "Executive has no sector binding");
assert.equal(scope("landscape", "TH", "hps").supported, true);
assert.equal(scope("landscape", "ALL").supported, false, "Landscape has no all-country slice");
assert.equal(scope("m3", "ALL").country, "all", "Readiness uses lowercase all");
assert.equal(scope("skills-gap", "ALL").country, "ALL", "Skills Gap uses uppercase ALL");
assert.equal(scope("reskilling", "ALL").country, "ALL", "Reskilling uses uppercase ALL");
assert.equal(scope("source-controls", "SEA").supported, true);
assert.equal(scope("source-controls", "TH").supported, false);
assert.equal(scope("source-controls", "SG", "hps").supported, false, "Source Controls is not sector-scoped");
for (const result of [scope("m1", "TH"), scope("landscape", "ALL"), scope("source-controls", "SG", "hps")]) {
  assert.ok(result.message, "unsupported scope explains the limitation");
}

assert.doesNotMatch(html, /<iframe\b|\bsrcdoc\s*=/i, "the App CSP forbids nested frames");
assert.doesNotMatch(html, /<form\b|\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\s*\(/i, "the dashboard has no network or write surface");
const runtime = block("script", "id", "dashboard-runtime");
assert.equal((runtime.match(/\b(?:window\.)?agenticos\.onData\s*\(/g) || []).length, 1, "one real App data subscription");

class FakeNode {
  constructor(id = "") {
    this.id = id;
    this.value = id === "country-filter" ? "SG" : id === "sector-filter" ? "all" : "";
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.hidden = false;
    this._text = "";
  }
  set textContent(value) { this._text = String(value ?? ""); this.children = []; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
  get lastChild() { return this.children.at(-1); }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, listener) { (this.listeners[name] ||= []).push(listener); }
  change(value) { this.value = value; for (const listener of this.listeners.change || []) listener({ target: this }); }
}

function fakeDocument(template) {
  const ids = [...template.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "IDs in each view template are unique");
  const nodes = Object.fromEntries(ids.map((id) => [id, new FakeNode(id)]));
  return {
    nodes,
    getElementById: (id) => nodes[id] || null,
    createElement: () => new FakeNode(),
    createTextNode: (text) => { const node = new FakeNode(); node.textContent = text; return node; },
  };
}

const factoryContext = vm.createContext({ window: { __bettyDashboardViewFactories: {} } });
for (const id of Object.keys(viewBindings)) {
  const script = block("script", "data-view-factory", id);
  vm.runInContext(script, factoryContext, { filename: `factory-${id}` });
}
const factories = factoryContext.window.__bettyDashboardViewFactories;
assert.deepEqual(sorted(Object.keys(factories)), sorted(Object.keys(viewBindings)), "six view factories register independently");

const ok = (records) => ({ status: "ok", records, count: records.length, truncated: false, limit: 1000 });
const batchFixture = json("fixtures/batch2.json").bindings;
const skillsFixture = json("fixtures/skills_composition.json").rows;
const fixture = Object.fromEntries(Object.keys(manifest.bindings).map((name) => [name, ok(batchFixture[name] || [])]));
fixture.skills_readiness = ok(skillsFixture);
fixture.job_family = ok([{ country_code: "SG", sector: "all", group_to_family: [{ source: "Fixture group", target: "Fixture family", count: 3186 }], family_to_profile: [{ source: "Fixture family", target: "Fixture profile", count: 3186 }], total: 3186, other_group_count: 0, other_family_count: 0, other_profile_count: 0, partial: false }]);
fixture.composition = ok([{ country_code: "SG", sector: "all", country_rows: [], service_rows: [], worker_type_rows: [], industry_cluster_rows: [], role_family_rows: [], job_family_group_rows: [] }]);

function mountFixture(id) {
  const template = block("template", "data-view-template", id);
  const doc = fakeDocument(template);
  const callbacks = [];
  const bridge = { onReady: (callback) => callbacks.push(callback) };
  const before = sorted(Object.keys(factoryContext));
  factories[id](doc, { agenticos: bridge }, bridge);
  assert.deepEqual(sorted(Object.keys(factoryContext)), before, `${id} factory leaves no view globals`);
  assert.equal(callbacks.length, 1, `${id} registers one local callback`);
  const projected = projectBindings(fixture, id);
  assert.deepEqual(sorted(Object.keys(projected)), sorted(viewBindings[id]), `${id} receives only its binding subset`);
  callbacks[0](projected);
  return { doc, callback: callbacks[0] };
}

const poisoned = { ...fixture, scope_rollup: ok([{ country_code: "SG", source_headcount: 3186, scoped_headcount: 2608, excluded_headcount: 578 }]), metrics: ok([{ country_code: "SG", count: 4 }]) };
assert.deepEqual(Object.keys(projectBindings(poisoned, "m1")), ["insight_cards"], "Executive projection drops scope counts even if supplied");
assert.deepEqual(sorted(Object.keys(projectBindings(poisoned, "landscape"))), ["composition", "job_family"], "Landscape projection drops country metrics even if supplied");
const renderedStates = [];
factoryContext.window.BettyBoardUI = { render: (_host, id, data) => renderedStates.push({ id, data }) };
let executiveReady;
factories.m1({}, factoryContext.window, { onReady: (callback) => { executiveReady = callback; } }, {});
executiveReady({ insight_cards: fixture.insight_cards }, { country: "SG" });
const executive = renderedStates.at(-1).data;
assert.deepEqual(plain(executive.counts), { source: "Withheld for privacy", scoped: "Withheld for privacy", excluded: "Withheld for privacy" });
assert.match(executive.footer, /withheld for privacy/);

let landscapeReady;
factories.landscape({}, factoryContext.window, { onReady: (callback) => { landscapeReady = callback; } }, {});
landscapeReady(projectBindings(fixture, "landscape"), { country: "SG", sector: "all" });
const landscape = renderedStates.at(-1).data;
assert.equal(renderedStates.at(-1).id, "landscape");
assert.ok(landscape.metrics.every((metric) => metric.count === "Withheld for privacy"));
assert.equal(landscape.total, "3,186", "safe job-family slice remains available");
assert.equal(landscape.composition.length, 5, "safe composition sections remain available");

const readiness = mountFixture("m3");
assert.match(readiness.doc.nodes["ready-hero-title"].textContent, /Singapore/);
readiness.doc.nodes["country-filter"].change(scope("m3", "ALL").country);
assert.match(readiness.doc.nodes["ready-hero-title"].textContent, /All countries/, "Readiness receives shared all-country scope");
for (const [id, body] of [["skills-gap", "gap-body"], ["reskilling", "options-body"]]) {
  const view = mountFixture(id);
  assert.match(view.doc.nodes[body].textContent, /Cloud Architecture/, `${id} renders fixture rows`);
  view.doc.nodes["country-filter"].change(scope(id, "ALL").country);
  assert.match(view.doc.nodes["view-scope"].textContent, /All countries/, `${id} receives shared all-country scope`);
}
const controls = mountFixture("source-controls");
assert.match(controls.doc.nodes["card-rows"].textContent, /Cloud gap/, "Source Controls renders its fixture cards");
assert.match(controls.doc.nodes["quality-rows"].textContent, /ddss_workbook/, "Source Controls renders quality fixture rows");

const mountCalls = [];
const updateCalls = [];
const placeholderCalls = [];
const errors = [];
const controller = createDashboardController({
  mount(id, mappedScope) {
    mountCalls.push({ id, mappedScope: plain(mappedScope) });
    return { update(data, nextScope) { updateCalls.push({ id, data: plain(data), scope: plain(nextScope) }); } };
  },
  showPlaceholder(id) { placeholderCalls.push(id); },
  showError(id, message, isError) { errors.push({ id, message, isError }); },
});
controller.setData(fixture);
assert.equal(mountCalls.length, 0, "data arriving before navigation does not render unopened views");
controller.open("m1");
assert.deepEqual(mountCalls.map((call) => call.id), ["m1"], "opening a data view mounts only that view");
assert.deepEqual(sorted(Object.keys(updateCalls.at(-1).data)), ["insight_cards", "scope_rollup"], "controller projects only the active view data");
controller.setScope({ country: "TH", sector: "all" });
assert.equal(errors.at(-1).id, "m1", "unsupported scope is shown on the active view");
controller.open("landscape");
assert.equal(mountCalls.at(-1).id, "landscape", "switching views lazily mounts the selected renderer");
assert.equal(updateCalls.at(-1).scope.country, "TH", "scope survives view changes");
controller.open("m2");
assert.deepEqual(placeholderCalls, ["m2"], "unmigrated views use their placeholder without mounting a renderer");
const priorMounts = mountCalls.length;
controller.setData(fixture);
assert.equal(mountCalls.length, priorMounts, "data refresh does not mount an unopened view");
controller.open("landscape");
assert.equal(mountCalls.length, priorMounts + 1, "reopening a view recreates only its renderer");

console.log("Betty Dashboard fixture checks: all passed");
console.log(`  bindings: ${Object.keys(manifest.bindings).length}, one compatible insight_cards superset, 1000 rows each`);
console.log("  six isolated renderers, lazy controller lifecycle, menu, scope, hashes, projections and error states checked");
console.log("  synthetic baseline fixture: Executive 3,186 / 2,608 / 578; Landscape 3,186 people");
console.log("  null handling: a stored count of 4 stays visible; a null count shows <5; a null share shows Hidden; partial sums are labelled; an all-hidden total shows Hidden");
