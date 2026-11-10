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
assert.deepEqual(Object.keys(manifest.bindings), ["metrics", "job_family"]);
assert.equal(manifest.bindings.metrics.table, "Betty · agg_dashboard_metrics_by_sector");
assert.equal(manifest.bindings.job_family.table, "Betty · agg_job_family_structure");

const names = ["people", "skills", "person_skills", "learning_enrolments", "job_postings", "market_trends"];
const slice = (country, sector, total, values, asJson = false) => {
  const other = Math.min(total, 2);
  const regular = total - other;
  const groupLinks = [
    ...(regular ? [{ source: "Group & <one>", target: "Family", count: regular }] : []),
    ...(other ? [{ source: "Other Job Family Groups", target: "Other Job Families", count: other }] : []),
  ];
  const profileLinks = [
    ...(regular ? [{ source: "Family", target: "Profile", count: regular }] : []),
    ...(other ? [{ source: "Other Job Families", target: "Other Job Profiles", count: other }] : []),
  ];
  return {
    metrics: names.map((table_name) => ({ country_code: country, sector, table_name, count: values[table_name] })),
    job_family: {
      country_code: country,
      sector,
      group_to_family: asJson ? JSON.stringify(groupLinks) : groupLinks,
      family_to_profile: asJson ? JSON.stringify(profileLinks) : profileLinks,
      total,
      other_group_count: other,
      other_family_count: other,
      other_profile_count: other,
    },
  };
};
const values = (n) => Object.fromEntries(names.map((name) => [name, n]));
const fixtures = [
  slice("SG", "all", 12, values(12)),
  slice("SG", "hps", 0, values(0), true),
  slice("TH", "hps", 7, values(7), true),
];
const dataFrom = (rows) => ({
  metrics: { status: "ok", records: rows.flatMap((row) => row.metrics), truncated: false, count: rows.flatMap((row) => row.metrics).length, limit: 1000 },
  job_family: { status: "ok", records: structuredClone(rows.map((row) => row.job_family)), truncated: false, count: rows.length, limit: 1000 },
});
const data = dataFrom(fixtures);

const sgHps = logic.computeView(data, "SG", "hps");
assert.equal(sgHps.total, 0, "a real zero is retained");
assert.equal(sgHps.metrics[0].count, 0);
assert.deepEqual(plain(sgHps.groupLinks), []);
assert.equal(logic.computeView(data, "SG", "all").total, 12, "country and sector scope stays exact");
assert.equal(logic.computeView(data, "TH", "hps").total, 7, "country slices stay separate");
assert.equal(logic.computeView(data, "SG", "hps").metrics[0].count, 0);
assert.equal(logic.computeView(data, "SG", "all").metrics[0].count, 12);
assert.equal(logic.computeView(data, "TH", "hps").metrics[0].count, 7);
assert.equal(logic.computeView(data, "SG", "hps").sectorName, "Health & Public Service");
assert.deepEqual(plain(logic.computeView(data, "SG", "all").groupLinks), [
  { source: "Group & <one>", target: "Family", count: 10 },
  { source: "Other Job Family Groups", target: "Other Job Families", count: 2 },
]);
assert.equal(logic.computeView(data, "SG", "all").otherGroup, 2);

const omitted = dataFrom([fixtures[0], fixtures[2]]);
assert.match(logic.computeView(omitted, "SG", "hps").error, /No metrics are available/);
const missingFamily = dataFrom(fixtures);
missingFamily.job_family.records = missingFamily.job_family.records.filter((row) => !(row.country_code === "SG" && row.sector === "hps"));
assert.match(logic.computeView(missingFamily, "SG", "hps").error, /Expected one job-family slice.*found 0/);
const incompleteMetrics = dataFrom([fixtures[0]]);
incompleteMetrics.metrics.records = incompleteMetrics.metrics.records.slice(0, 5);
assert.match(logic.computeView(incompleteMetrics, "SG", "all").error, /slice is incomplete/);
assert.match(logic.computeView({ ...data, metrics: { ...data.metrics, status: "unavailable" } }, "SG", "all").error, /metrics binding is unavailable/);
assert.match(logic.computeView({ ...data, job_family: { ...data.job_family, truncated: true } }, "SG", "all").error, /truncated/);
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

class Element {
  constructor(id = "") {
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
  appendChild(child) { this.children.push(child); return child; }
  addEventListener(event, callback) { this.listeners[event] = callback; }
}
const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => [match[1], new Element(match[1])]));
const callbacks = [];
const sandbox = Object.assign(logic, {
  document: {
    getElementById: (id) => elements.get(id),
    createElement: () => new Element(),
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
elements.get("country-filter").value = "TH";
elements.get("sector-filter").value = "hps";
elements.get("sector-filter").listeners.change();
assert.equal(elements.get("family-total").textContent, "7 people in this slice", "filter change selects the matching slice");
elements.get("country-filter").value = "SG";
elements.get("country-filter").listeners.change();
assert.equal(elements.get("family-total").textContent, "0 people in this slice", "the selected real zero is printed normally");
assert.match(elements.get("group-links").textContent, /No links in this zero-count slice/);
elements.get("country-filter").value = "TH";
elements.get("country-filter").listeners.change();
callbacks[0](dataFrom([slice("TH", "hps", 9, values(9))]));
assert.equal(elements.get("family-total").textContent, "9 people in this slice", "refreshed data redraws the existing view");
callbacks[0]({ ...data, metrics: { ...data.metrics, status: "unavailable" } });
assert.equal(elements.get("landscape-status").hidden, false);
assert.equal(elements.get("landscape-status").attributes.role, "alert");
assert.equal(elements.get("landscape-content").hidden, true);
callbacks[0](data);
assert.equal(elements.get("landscape-status").hidden, true, "a fresh successful callback clears the error state");
assert.equal(elements.get("landscape-status").attributes.role, "status");

console.log("landscape App fixture checks: all passed");
console.log("  contracts: 2 bindings match the manifest; limit 1000 each");
console.log("  scope: SG all, SG hps zero, and TH hps remain distinct");
console.log("  states: missing slice, incomplete metrics, unavailable, truncated, invalid link sums and mismatched Other counters refuse to render");
console.log("  bridge: mock onData renders, filters, preserves zero, escapes source text and accepts refresh updates");
