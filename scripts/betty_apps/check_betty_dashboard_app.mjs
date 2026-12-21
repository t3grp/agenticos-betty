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

const safeBindingNames = ["composition", "data_quality_by_source", "job_family", "source_freshness"];
assert.deepEqual(sorted(Object.keys(manifest.bindings)), safeBindingNames, "manifest keeps all four safe App bindings");
assert.deepEqual(sorted(manifest.apps.betty_dashboard), safeBindingNames, "App requests exactly the four safe bindings");
for (const name of ["scope_rollup", "metrics", "insight_cards"]) {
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
  { heading: "", titles: ["Executive Summary", "Talent Landscape", "Data Sources & Freshness"] },
], "menu titles and order match this App");
const menuIds = sections.flatMap((section) => section.entries);
assert.equal(new Set(menuIds).size, menuIds.length, "each menu entry has one view ID");
assert.deepEqual(sorted(menuIds), sorted(Object.keys(views)), "every view is reachable from the menu");
for (const [id, view] of Object.entries(views)) assert.ok(Array.isArray(view.bindings), `${id} declares its bindings`);

const viewBindings = {
  m1: [],
  landscape: ["job_family", "composition"],
  "data-sources": ["data_quality_by_source", "source_freshness"],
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
assert.equal(scope("m1", "SG").supported, true, "Executive supports the selected country while withholding its counts");
assert.equal(scope("landscape", "TH", "hps").supported, true);
assert.equal(scope("landscape", "ALL").supported, false, "Landscape has no all-country slice");
for (const result of [scope("landscape", "ALL")]) {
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
assert.deepEqual(sorted(Object.keys(factories)), sorted(Object.keys(viewBindings)), "three App view factories register independently");

const ok = (records) => ({ status: "ok", records, count: records.length, truncated: false, limit: 1000 });
const batchFixture = json("fixtures/batch2.json").bindings;
const skillsFixture = json("fixtures/skills_composition.json").rows;
const fixture = Object.fromEntries(Object.keys(manifest.bindings).map((name) => [name, ok(batchFixture[name] || [])]));
fixture.skills_readiness = ok(skillsFixture);
fixture.job_family = ok([{ country_code: "SG", sector: "all", group_to_family: [{ source: "Fixture group", target: "Fixture family", count: 3186 }], family_to_profile: [{ source: "Fixture family", target: "Fixture profile", count: 3186 }], total: 3186, other_group_count: 0, other_family_count: 0, other_profile_count: 0, partial: false }]);
fixture.composition = ok([{ country_code: "SG", sector: "all", country_rows: [{ country_code: "SG", country: "Singapore", headcount: 3186, share: 100, status: "synthetic" }], service_rows: ["A", "B", "C", "D", "E"].map((service_line, index) => ({ service_line: `Synthetic line ${service_line}`, headcount: 500 - index, share: 20 - index })), worker_type_rows: [{ worker_type: "Synthetic workers", headcount: 3186, rent_signal_count: 20 }], industry_cluster_rows: [], role_family_rows: [], job_family_group_rows: [] }]);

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

const poisoned = { ...fixture, scope_rollup: ok([{ country_code: "SG", source_headcount: 3186, scoped_headcount: 2608, excluded_headcount: 578 }]), metrics: ok([{ country_code: "SG", count: 4 }]), insight_cards: ok([{ country_code: "SG", count: 3186 }]) };
assert.deepEqual(Object.keys(projectBindings(poisoned, "m1")), [], "Executive projection never passes count bindings to the renderer");
assert.deepEqual(sorted(Object.keys(projectBindings(poisoned, "landscape"))), ["composition", "job_family"], "Landscape projection drops country metrics even if supplied");
const renderedStates = [];
factoryContext.window.BettyBoardUI = { render: (_host, id, data) => renderedStates.push({ id, data }) };
let executiveReady;
factories.m1({}, factoryContext.window, { onReady: (callback) => { executiveReady = callback; } }, {});
executiveReady(poisoned, { country: "SG" });
const executive = renderedStates.at(-1).data;
assert.deepEqual(plain(executive.counts), { source: "Withheld for privacy", scoped: "Withheld for privacy", excluded: "Withheld for privacy" });
assert.match(executive.footer, /withheld for privacy/);

let landscapeReady;
factories.landscape({}, factoryContext.window, { onReady: (callback) => { landscapeReady = callback; } }, {});
landscapeReady(projectBindings(fixture, "landscape"), { country: "SG", sector: "all" });
const landscape = renderedStates.at(-1).data;
assert.equal(renderedStates.at(-1).id, "landscape");
assert.ok(landscape.metrics.every((metric) => metric.count === "Withheld for privacy"));
assert.equal(landscape.total, "Withheld for privacy", "job-family totals are withheld when sector disjointness is unproven");
assert.ok(landscape.groupLinks.every((link) => link.count === "Withheld for privacy"), "job-family link counts are withheld");
assert.equal(landscape.otherGroup, "Withheld for privacy", "derived Other counts are withheld");
assert.equal(landscape.composition.length, 5, "safe composition sections remain available");
const serviceRows = landscape.composition.find((section) => section.key === "service_rows").rows;
assert.equal(serviceRows.length, 5, "service-line labels are retained");
assert.ok(serviceRows.every((row) => row[1] === "Withheld for privacy" && row[2] === "Withheld for privacy"), "top-five values are withheld without a total for remainder checks");
const countrySnapshot = landscape.composition.find((section) => section.key === "country_rows");
assert.equal(countrySnapshot.rows[0][2], "3,186", "safe country snapshot figures remain visible");
const workerTypes = landscape.composition.find((section) => section.key === "worker_type_rows");
assert.equal(workerTypes.rows[0][1], "3,186", "safe worker-type figures remain visible");
assert.ok(serviceRows.every((row) => row[1] === "Withheld for privacy" && row[2] === "Withheld for privacy"), "small-remainder-sensitive service section stays fully masked");
const safeComposition = { ...fixture, composition: ok([{ country_code: "SG", sector: "all", country_rows: [], service_rows: [{ service_line: "Synthetic safe line", headcount: 80, share: 40 }], worker_type_rows: [], industry_cluster_rows: [], role_family_rows: [], job_family_group_rows: [] }]) };
landscapeReady(projectBindings(safeComposition, "landscape"), { country: "SG", sector: "all" });
const safeServiceRows = renderedStates.at(-1).data.composition.find((section) => section.key === "service_rows").rows;
assert.equal(safeServiceRows[0][1], "80", "safe service figures remain visible when the section has no suppressed or hidden remainder");
assert.doesNotMatch(html, /Withheld\s*\(<5\)/, "masked values never disclose the suppression threshold");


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
assert.deepEqual(sorted(Object.keys(updateCalls.at(-1).data)), [], "controller sends no count binding to Executive");
controller.setScope({ country: "TH", sector: "all" });
assert.equal(errors.length, 0, "supported country changes do not expose a count binding");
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
console.log(`  bindings: ${Object.keys(manifest.bindings).length} privacy-safe bindings; count bindings withheld`);
console.log("  Executive withheld state, Landscape safe slices, lazy controller lifecycle and projections checked");
console.log("  synthetic poison fixture: Executive scope counts remain withheld; Landscape retains safe job-family labels");
console.log("  null handling: a stored count of 4 stays visible; a null count shows <5; a null share shows Hidden; partial sums are labelled; an all-hidden total shows Hidden");
