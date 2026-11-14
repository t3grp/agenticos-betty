import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "landscape_app.html"), "utf8");
const manifest = JSON.parse(readFileSync(join(here, "landscape_app_bindings.json"), "utf8"));
const block = html.match(/<script id="landscape-logic">([\s\S]*?)<\/script>/);
assert.ok(block, "landscape logic block exists");
const logic = {};
vm.runInNewContext(block[1], logic);
const plain = (value) => JSON.parse(JSON.stringify(value));

for (const [name, binding] of Object.entries(manifest.bindings)) {
  assert.deepEqual(plain(logic.BINDINGS[name]).sort(), Object.keys(binding.fields).sort(), `${name} fields match the page manifest`);
  assert.equal(binding.limit, 1000);
}
assert.deepEqual(Object.keys(manifest.bindings), ["metrics", "job_family", "composition"]);
assert.equal(manifest.bindings.metrics.table, "Betty · agg_dashboard_metrics_by_sector");
assert.equal(manifest.bindings.job_family.table, "Betty · agg_job_family_structure");
assert.equal(manifest.bindings.composition.table, "Betty · agg_landscape_composition");

const names = ["people", "skills", "person_skills", "learning_enrolments", "job_postings", "market_trends"];
// Mirrors the source SQL: a bucket under 5 feeds no link, sum or Other count, and partial marks a hidden bucket.
// Totals and Other counts under 5 are dropped as top-level keys; metric counts under 5 stay null.
const visible = (value) => (value >= 5 ? value : 0);
const shown = (value) => (value >= 5 ? value : null);
const topLevel = (key, value) => (value === null ? {} : { [key]: value });
const slice = (country, sector, total, values, asJson = false, otherCount = 2) => {
  const other = Math.min(otherCount, total);
  const regular = total - other;
  const groupLinks = [
    ...(visible(regular) ? [{ source: "Group & <one>", target: "Family", count: regular }] : []),
    ...(visible(other) ? [{ source: "Other Job Family Groups", target: "Other Job Families", count: other }] : []),
  ];
  const profileLinks = [
    ...(visible(regular) ? [{ source: "Family", target: "Profile", count: regular }] : []),
    ...(visible(other) ? [{ source: "Other Job Families", target: "Other Job Profiles", count: other }] : []),
  ];
  return {
    metrics: names.map((table_name) => ({ country_code: country, sector, table_name, ...topLevel("count", shown(values[table_name])) })),
    job_family: {
      country_code: country,
      sector,
      group_to_family: asJson ? JSON.stringify(groupLinks) : groupLinks,
      family_to_profile: asJson ? JSON.stringify(profileLinks) : profileLinks,
      ...topLevel("total", shown(visible(regular) + visible(other))),
      ...topLevel("other_group_count", shown(visible(other))),
      ...topLevel("other_family_count", shown(visible(other))),
      ...topLevel("other_profile_count", shown(visible(other))),
      partial: (regular > 0 && regular < 5) || (other > 0 && other < 5),
    },
  };
};
const values = (n) => Object.fromEntries(names.map((name) => [name, n]));
const compositionSlice = (country, sector, { emptyService = false, snapshot = 1284 } = {}, asJson = false) => {
  const row = {
    country_code: country,
    sector,
    country_rows: [{ country_code: country, country: country === "SG" ? "Singapore" : "Thailand", headcount: snapshot, share: 100, status: "source snapshot" }],
    service_rows: emptyService ? [] : [
    { service_line: "Alpha", headcount: 5, share: 40 },
    { service_line: "Beta", headcount: null, share: null },
    ],
    worker_type_rows: [{ worker_type: "employee", headcount: 7, rent_signal_count: null }],
    industry_cluster_rows: [{ leadership_cluster: "HMPS", raw_industry_level_1: "Health", raw_industry: "Care <script>", headcount: 7, requires_human_review: true, source_trace: '{"source":"<script>alert(1)</script>"}' }],
    role_family_rows: [{ role_family: "Manager", headcount: 12, count: 12, share: 43 }],
    job_family_group_rows: [{ label: "Operations", headcount: null, count: null, share: null }],
  };
  if (asJson) {
    for (const key of ["country_rows", "service_rows", "worker_type_rows", "industry_cluster_rows", "role_family_rows", "job_family_group_rows"]) {
      row[key] = JSON.stringify(row[key]);
    }
  }
  return row;
};
const fixtures = [
  { ...slice("SG", "all", 12, values(12), false, 7), composition: compositionSlice("SG", "all", { snapshot: 1284 }) },
  { ...slice("SG", "hps", 0, values(0), true), composition: compositionSlice("SG", "hps", { emptyService: true, snapshot: 701 }) },
  { ...slice("TH", "hps", 7, values(7), true), composition: compositionSlice("TH", "hps", { snapshot: 7 }, true) },
];
const dataFrom = (rows) => ({
  metrics: { status: "ok", records: rows.flatMap((row) => row.metrics), truncated: false, count: rows.flatMap((row) => row.metrics).length, limit: 1000 },
  job_family: { status: "ok", records: structuredClone(rows.map((row) => row.job_family)), truncated: false, count: rows.length, limit: 1000 },
  composition: { status: "ok", records: structuredClone(rows.map((row) => row.composition)), truncated: false, count: rows.length, limit: 1000 },
});
const data = dataFrom(fixtures);

const sgHps = logic.computeView(data, "SG", "hps");
assert.equal(sgHps.total, null, "a real zero is suppressed, so the total is null");
assert.equal(sgHps.metrics[0].count, null);
assert.deepEqual(plain(sgHps.groupLinks), []);
assert.equal(logic.computeView(data, "SG", "all").total, 12, "country and sector scope stays exact");
assert.equal(logic.computeView(data, "SG", "all").partial, false, "a slice with no hidden bucket is not partial");
assert.equal(logic.computeView(data, "TH", "hps").total, 5, "country slices stay separate, and the hidden Other bucket leaves the total");
assert.equal(logic.computeView(data, "TH", "hps").partial, true, "a hidden bucket makes the slice partial");
assert.equal(logic.computeView(data, "SG", "hps").metrics[0].count, null);
assert.equal(logic.computeView(data, "SG", "all").metrics[0].count, 12);
assert.equal(logic.computeView(data, "TH", "hps").metrics[0].count, 7);
assert.equal(logic.computeView(data, "SG", "all").compositionSections[0].rows[0].headcount, 1284, "stored snapshot counts remain independent from metrics");
assert.deepEqual(plain(logic.computeView(data, "SG", "hps").compositionSections[1].rows), [], "empty source arrays remain empty sections");
assert.deepEqual(plain(logic.computeView(data, "TH", "hps").compositionSections[1].rows), [{ service_line: "Alpha", headcount: 5, share: 40 }, { service_line: "Beta", headcount: null, share: null }], "source row order is preserved and suppressed values stay null");
assert.equal(logic.computeView(data, "SG", "all").compositionSections[3].rows[0].requires_human_review, true);
assert.equal(logic.computeView(data, "SG", "all").compositionSections[3].rows[0].source_trace, '{"source":"<script>alert(1)</script>"}');
assert.equal(logic.computeView(data, "SG", "hps").sectorName, "Health & Public Service");
assert.deepEqual(plain(logic.computeView(data, "SG", "all").groupLinks), [
  { source: "Group & <one>", target: "Family", count: 5 },
  { source: "Other Job Family Groups", target: "Other Job Families", count: 7 },
]);
assert.equal(logic.computeView(data, "SG", "all").otherGroup, 7);

const omitted = dataFrom([fixtures[0], fixtures[2]]);
assert.match(logic.computeView(omitted, "SG", "hps").error, /No metrics are available/);
const missingFamily = dataFrom(fixtures);
missingFamily.job_family.records = missingFamily.job_family.records.filter((row) => !(row.country_code === "SG" && row.sector === "hps"));
assert.match(logic.computeView(missingFamily, "SG", "hps").error, /Expected one job-family slice.*found 0/);
const missingComposition = dataFrom(fixtures);
missingComposition.composition.records = missingComposition.composition.records.filter((row) => !(row.country_code === "SG" && row.sector === "hps"));
assert.match(logic.computeView(missingComposition, "SG", "hps").error, /Expected one composition slice.*found 0/);
const duplicateComposition = dataFrom(fixtures);
duplicateComposition.composition.records.push(structuredClone(duplicateComposition.composition.records[0]));
assert.match(logic.computeView(duplicateComposition, "SG", "all").error, /Expected one composition slice.*found 2/);
const incompleteMetrics = dataFrom([fixtures[0]]);
incompleteMetrics.metrics.records = incompleteMetrics.metrics.records.slice(0, 5);
assert.match(logic.computeView(incompleteMetrics, "SG", "all").error, /slice is incomplete/);
assert.match(logic.computeView({ ...data, metrics: { ...data.metrics, status: "unavailable" } }, "SG", "all").error, /metrics binding is unavailable/);
assert.match(logic.computeView({ ...data, job_family: { ...data.job_family, truncated: true } }, "SG", "all").error, /truncated/);
assert.match(logic.computeView({ ...data, composition: { ...data.composition, status: "unavailable" } }, "SG", "all").error, /composition binding is unavailable/);
assert.match(logic.computeView({ ...data, composition: { ...data.composition, truncated: true } }, "SG", "all").error, /composition binding is truncated/);
const badSum = dataFrom([fixtures[0]]);
badSum.job_family.records[0].group_to_family[0].count = 11;
assert.match(logic.computeView(badSum, "SG", "all").error, /link totals do not match/);
for (const field of ["other_group_count", "other_family_count", "other_profile_count"]) {
  const badOther = dataFrom([fixtures[0]]);
  badOther.job_family.records[0][field] = 0;
  assert.match(logic.computeView(badOther, "SG", "all").error, /Other counters do not match/);
}
const badFamilyBridge = dataFrom([fixtures[0]]);
badFamilyBridge.job_family.records[0].family_to_profile[1].source = "Family";
assert.match(logic.computeView(badFamilyBridge, "SG", "all").error, /Other counters do not match/);
const badJson = dataFrom([fixtures[0]]);
badJson.job_family.records[0].group_to_family = "not json";
assert.throws(() => logic.computeView(badJson, "SG", "all"), /not valid JSON/);
const badCompositionJson = dataFrom([fixtures[0]]);
badCompositionJson.composition.records[0].service_rows = "not json";
assert.throws(() => logic.computeView(badCompositionJson, "SG", "all"), /Composition service_rows is not valid JSON/);
const nullText = dataFrom([fixtures[0]]);
nullText.composition.records[0].service_rows = JSON.stringify([{ service_line: null, headcount: 5, share: 40 }]);
assert.throws(() => logic.computeView(nullText, "SG", "all"), /service_line is not text/, "text is never rendered as null");
const shortLink = dataFrom([fixtures[0]]);
shortLink.job_family.records[0].group_to_family[0].count = 3;
assert.throws(() => logic.computeView(shortLink, "SG", "all"), /is not an integer of 5 or more/, "a link holds only a visible bucket");
const nullLink = dataFrom([fixtures[0]]);
nullLink.job_family.records[0].group_to_family[0].count = null;
assert.throws(() => logic.computeView(nullLink, "SG", "all"), /is not a non-negative number/, "a link count is never null");
const textPartial = dataFrom([fixtures[0]]);
textPartial.job_family.records[0].partial = "false";
assert.throws(() => logic.computeView(textPartial, "SG", "all"), /partial is not a boolean/, "partial is a strict boolean");

class Element {
  constructor(tagName = "div", id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.children = [];
    this.hidden = false;
    this.value = id === "country-filter" ? "SG" : "all";
    this.attributes = {};
    this.listeners = {};
    this.className = "";
    this.colSpan = 1;
    this._text = "";
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
  setAttribute(key, value) { this.attributes[key] = value; }
  getAttribute(key) { return this.attributes[key] ?? null; }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener(event, callback) { this.listeners[event] = callback; }
}
const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => [match[1], new Element("div", match[1])]));
const callbacks = [];
const sandbox = Object.assign(logic, {
  document: {
    getElementById: (id) => elements.get(id),
    createElement: (tag) => new Element(tag),
  },
  Intl,
  Number,
  Object,
  Array,
  JSON,
  agenticos: { onData: (callback) => callbacks.push(callback) },
});
const renderer = html.match(/<script id="landscape-render">([\s\S]*?)<\/script>/);
assert.ok(renderer, "renderer block exists");
vm.runInNewContext(renderer[1], sandbox);
assert.equal(callbacks.length, 1, "renderer registers one App data callback");
assert.equal(sandbox.computeView(data, "SG", "all").error, undefined);
callbacks[0](data);
assert.equal(elements.get("landscape-status").hidden, true, elements.get("landscape-status").textContent);
assert.match(elements.get("group-links").textContent, /Group & <one>/, "source text is rendered as text");
assert.equal(elements.get("family-total").textContent, "12 people in this slice");
let renderedSections = elements.get("composition-sections").children;
const containsTag = (element, tagName) => element.tagName === tagName || element.children.some((child) => containsTag(child, tagName));
assert.equal(renderedSections.length, 6, "all six composition sections are rendered through the callback");
assert.ok(renderedSections.every((section) => section.tagName === "SECTION" && section.getAttribute("aria-labelledby")), "composition output uses named semantic sections");
assert.ok(renderedSections.every((section) => containsTag(section, "TABLE")), "each composition section exposes a real table");
assert.match(renderedSections[0].textContent, /1,284/, "composition snapshot remains distinct from metric count 12");
assert.match(renderedSections[3].textContent, /true/, "human-review flag remains visible");
assert.match(renderedSections[3].textContent, /<script>alert\(1\)<\/script>/, "trace text is preserved as text");
assert.equal(logic.computeView(data, "SG", "all").compositionSections[4].rows[0].count, 12, "role-family source count field is retained");
assert.equal(logic.computeView(data, "SG", "all").compositionSections[5].rows[0].count, null, "a suppressed job-family-group count stays null");
assert.match(renderedSections[4].textContent, /Count/, "role-family table exposes the source count column");
assert.match(renderedSections[5].textContent, /Count/, "job-family-group table exposes the source count column");
assert.match(renderedSections[1].textContent, /Beta<5Hidden/, "a suppressed service line shows its count as under 5 and its share as Hidden");
assert.match(renderedSections[5].textContent, /Operations<5<5Hidden/, "a suppressed job-family group shows no number");
const renderedText = () => [...elements.values()].map((element) => element.textContent).join("\n");
assert.doesNotMatch(renderedText(), /NaN|\bnull\b|undefined/, "rendered output never shows NaN, null or undefined");
elements.get("sector-filter").value = "hps";
elements.get("sector-filter").listeners.change();
renderedSections = elements.get("composition-sections").children;
assert.match(renderedSections[1].textContent, /No rows in this source section/, "empty arrays have an explicit empty state");
elements.get("country-filter").value = "TH";
elements.get("sector-filter").value = "hps";
elements.get("sector-filter").listeners.change();
assert.equal(elements.get("family-total").textContent, "5 people in this slice (partial)", "filter change selects the matching slice, and a hidden bucket marks it partial");
assert.doesNotMatch(elements.get("group-links").textContent, /Other Job Families/, "a hidden Other bucket is left out of the links");
assert.equal(elements.get("other-groups").textContent, "People in Other groups: <5 (partial)", "a hidden Other counter is labelled partial");
elements.get("country-filter").value = "SG";
elements.get("country-filter").listeners.change();
assert.equal(elements.get("family-total").textContent, "<5 people in this slice", "a real zero is suppressed and prints as under 5");
assert.match(elements.get("group-links").textContent, /Link detail is hidden for slices under 5 people\./, "a suppressed slice hides its link detail");
assert.equal(elements.get("other-groups").textContent, "People in Other groups: <5", "a suppressed Other counter prints as under 5");
assert.equal((elements.get("landscape-metrics").textContent.match(/<5/g) || []).length, 6, "every suppressed metric prints as under 5");
assert.doesNotMatch(elements.get("landscape-metrics").textContent, /0/, "a suppressed metric never prints zero");
assert.doesNotMatch(renderedText(), /NaN|\bnull\b|undefined/, "the zero slice renders no NaN, null or undefined");
elements.get("country-filter").value = "TH";
elements.get("country-filter").listeners.change();
callbacks[0](dataFrom([{ ...slice("TH", "hps", 9, values(9)), composition: compositionSlice("TH", "hps", { snapshot: 9 }, true) }]));
assert.equal(elements.get("family-total").textContent, "7 people in this slice (partial)", "refreshed data redraws the existing view");
assert.equal(elements.get("composition-sections").children[0].textContent.includes("9"), true, "refresh callback redraws composition tables with the new scoped snapshot");
callbacks[0]({ ...data, metrics: { ...data.metrics, status: "unavailable" } });
assert.equal(elements.get("landscape-status").hidden, false);
assert.equal(elements.get("landscape-status").attributes.role, "alert");
assert.equal(elements.get("landscape-content").hidden, true);
callbacks[0](data);
assert.equal(elements.get("landscape-status").hidden, true, "a fresh successful callback clears the error state");
assert.equal(elements.get("landscape-status").attributes.role, "status");
callbacks[0]({ ...data, composition: { ...data.composition, status: "unavailable" } });
assert.match(elements.get("landscape-status").textContent, /composition binding is unavailable/);
assert.equal(elements.get("landscape-content").hidden, true, "an unavailable composition binding is visible as an App error");
elements.get("country-filter").value = "SG";
elements.get("sector-filter").value = "hps";
callbacks[0](missingComposition);
assert.match(elements.get("landscape-status").textContent, /Expected one composition slice.*found 0/);
assert.equal(elements.get("landscape-content").hidden, true, "an absent composition slice is not shown as an empty section");
elements.get("sector-filter").value = "all";
callbacks[0](badCompositionJson);
assert.match(elements.get("landscape-status").textContent, /Composition service_rows is not valid JSON/);
assert.equal(elements.get("landscape-content").hidden, true, "invalid composition JSON is visible as an App error");
callbacks[0](data);
assert.equal(elements.get("landscape-status").hidden, true);

console.log("landscape App fixture checks: all passed");
console.log("  contracts: 3 bindings match the manifest; limit 1000 each");
console.log("  scope: SG all, SG hps suppressed, and TH hps remain distinct");
console.log("  composition: six semantic tables; source snapshots stay independent; empty arrays, scope errors, JSON strings, review flags and text traces are covered");
console.log("  states: missing/duplicate slices, incomplete metrics, unavailable, truncated, invalid JSON/link sums and mismatched Other counters refuse to render");
console.log("  bridge: mock onData renders, filters, shows zero as under 5, renders text safely and refreshes all three bindings");
