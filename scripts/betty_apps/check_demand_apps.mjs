// Node checks for the batch 2 Apps: pipeline_app.html and ddss_app.html.
// Loads each file's logic block alone in a vm context. No browser, no network.
// Run: node scripts/betty_apps/check_demand_apps.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(path.join(here, "fixtures/batch2.json"), "utf8"));
const bindingsContract = JSON.parse(readFileSync(path.join(here, "batch2_bindings.json"), "utf8"));

let passed = 0;
let failed = 0;
const failures = [];

function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS " + label);
  } catch (err) {
    failed += 1;
    failures.push(label);
    console.log("FAIL " + label + " :: " + err.message);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function assertEq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error((msg || "value") + ": expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
  }
}

// Turn a fixture bindings map into the runtime envelope the Apps receive.
function envelope(rows, overrides) {
  return Object.assign({ status: "ok", records: rows, count: rows.length, truncated: false, limit: 1000 }, overrides || {});
}

function fullData(overrides) {
  const data = {};
  for (const name of Object.keys(fixture.bindings)) data[name] = envelope(fixture.bindings[name]);
  return Object.assign(data, overrides || {});
}

// Extract the logic block of one HTML file and run it in its own context.
function loadLogic(file) {
  const html = readFileSync(path.join(here, file), "utf8");
  const match = html.match(/<script id="([a-z-]+-logic)">([\s\S]*?)<\/script>/);
  if (!match) throw new Error(file + " has no logic block");
  const context = vm.createContext({});
  vm.runInContext(match[2], context, { filename: file });
  return { context, html };
}

const pipeline = loadLogic("pipeline_app.html");
const ddss = loadLogic("ddss_app.html");
const pView = (data, c, s) => vm.runInContext("computeView", pipeline.context)(data, c, s);
const dView = (data, c, s) => vm.runInContext("computeView", ddss.context)(data, c, s);
const pBindings = vm.runInContext("BINDINGS", pipeline.context);
const dBindings = vm.runInContext("BINDINGS", ddss.context);

// ---- contract ----
check("pipeline bindings match the contract for app pipeline", () => {
  assertEq(Object.keys(pBindings).sort(), [...bindingsContract.apps.pipeline].sort(), "pipeline binding names");
});
check("ddss bindings match the contract for app ddss_sea", () => {
  assertEq(Object.keys(dBindings).sort(), [...bindingsContract.apps.ddss_sea].sort(), "ddss binding names");
});
check("each App's fields match the contract field lists", () => {
  for (const name of Object.keys(pBindings)) {
    assertEq(pBindings[name], Object.keys(bindingsContract.bindings[name].fields), "pipeline field list " + name);
  }
  for (const name of Object.keys(dBindings)) {
    assertEq(dBindings[name], Object.keys(bindingsContract.bindings[name].fields), "ddss field list " + name);
  }
});

// ---- pipeline: scope and values from the pinned fixture ----
check("pipeline SG ready with live counts from the fixture", () => {
  const v = pView(fullData(), "SG", "all");
  assertEq(v.state, "ready");
  assertEq(v.live, true);
  assertEq(v.stats.map((s) => s.value), [4, 3, 1, 6], "open, with pipeline, uncovered, candidates");
});
check("pipeline uncovered is open minus with-pipeline per cluster", () => {
  const v = pView(fullData(), "SG", "all");
  const unclassified = v.clusters.find((c) => c.cluster === "Unclassified");
  assert(unclassified, "Unclassified cluster kept as a source cluster");
  assertEq(unclassified.uncovered, 1, "Unclassified uncovered");
});
check("pipeline keeps the (none) stage label", () => {
  const v = pView(fullData(), "SG", "all");
  assert(v.stages.some((s) => s.stage === "(none)"), "(none) stage present");
});
check("pipeline sector scope is not available, never zero", () => {
  const v = pView(fullData(), "SG", "hps");
  assertEq(v.state, "unavailable");
});
check("pipeline distinguishes zero demand from an unmeasured total", () => {
  const v = pView(fullData(), "ID", "all");
  assertEq(v.state, "ready");
  assertEq(v.live, false);
  assertEq(v.stats.map((s) => s.value), ["Pending", "Pending", "Pending", "Pending"]);
  const rows = fixture.bindings.ddss_totals.map((row) => row.country_code === "SG" ? { ...row, demand_roles: null } : row);
  const unknown = pView(fullData({ ddss_totals: envelope(rows) }), "SG", "all");
  assertEq(unknown.live, true);
  assertEq(unknown.roles[0].value, null);
  assert(unknown.heroCopy.includes("Demand roles are not measured"), "null demand total is named as not measured");
});
check("pipeline country with demand but no cluster rows is not measured, not zero", () => {
  const v = pView(fullData(), "TH", "all");
  assertEq(v.live, true);
  assertEq(v.stats[0].value, null, "open roles null");
  assertEq(v.stats[2].value, null, "uncovered null");
});
check("pipeline null in a summed field stays null, never zero", () => {
  const data = fullData();
  data.ddss_cluster_gap.records = [{ country_code: "SG", skill_cluster: "Cloud", open_roles: null, with_pipeline: 1 }];
  data.ddss_cluster_gap.count = 1;
  const v = pView(data, "SG", "all");
  assertEq(v.stats[0].value, null, "open null");
  assertEq(v.stats[2].value, null, "uncovered null");
});

// ---- pipeline: failure paths ----
check("pipeline missing binding is pending", () => {
  const data = fullData();
  delete data.ddss_supply_stage;
  assertEq(pView(data, "SG", "all").state, "pending");
});
check("pipeline unavailable binding is an error", () => {
  const data = fullData({ ddss_cluster_gap: envelope([], { status: "unavailable" }) });
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline truncated binding is an error, not a partial total", () => {
  const data = fullData({ ddss_supply_stage: envelope(fixture.bindings.ddss_supply_stage, { truncated: true }) });
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline row count over the 1000 cap is an error", () => {
  const data = fullData({ ddss_supply_stage: envelope(fixture.bindings.ddss_supply_stage, { count: 1001 }) });
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline repeated grain is an error", () => {
  const data = fullData();
  data.ddss_cluster_gap.records = [...data.ddss_cluster_gap.records, data.ddss_cluster_gap.records[0]];
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline with-pipeline above open roles is an error", () => {
  const data = fullData();
  data.ddss_cluster_gap.records = [{ country_code: "SG", skill_cluster: "X", open_roles: 1, with_pipeline: 2 }];
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline unknown supply stage is an error, not a new row", () => {
  const data = fullData();
  data.ddss_supply_stage.records = [{ country_code: "SG", stage: "Mystery", candidate_count: 1 }];
  assertEq(pView(data, "SG", "all").state, "error");
});
check("pipeline refresh: new data replaces the old view", () => {
  const first = pView(fullData(), "SG", "all");
  const second = pView(fullData({ ddss_supply_stage: envelope([{ country_code: "SG", stage: "Filled", candidate_count: 9 }]) }), "SG", "all");
  assertEq(first.stats[3].value, 6, "first candidates");
  assertEq(second.stats[3].value, 9, "refreshed candidates");
});

// ---- ddss_sea: scope and values ----
check("ddss SG ready with totals from the fixture", () => {
  const v = dView(fullData(), "SG", "all");
  assertEq(v.state, "ready");
  assertEq(v.live, true);
  assertEq(v.stats.map((s) => s.value), [4, 1, 1, 18.3], "demand, overdue, critical, aging");
});
check("ddss status mix sums to the total role count and shares sum to 1", () => {
  const v = dView(fullData(), "SG", "all");
  const total = v.composition.reduce((sum, row) => sum + row.roles, 0);
  assertEq(total, 4, "role total");
  const shares = v.composition.reduce((sum, row) => sum + row.share, 0);
  assert(Math.abs(shares - 1) < 1e-9, "shares sum to 1, got " + shares);
});
check("ddss keeps the (none) and Unclassified source labels", () => {
  const v = dView(fullData(), "SG", "all");
  assert(v.heatmap.some((row) => row.skill_category_group === "(none)"), "(none) skill group kept");
  const sg = dView(fullData(), "SG", "all").heatmap;
  assertEq(sg.length, 3, "SG heatmap groups");
});
check("ddss distinguishes zero demand from an unmeasured total", () => {
  const v = dView(fullData(), "ID", "all");
  assertEq(v.state, "ready");
  assertEq(v.live, false);
  assertEq(v.stats.map((s) => s.value), ["Pending", "Pending", "Pending", "Pending"]);
  const rows = fixture.bindings.ddss_totals.map((row) => row.country_code === "SG" ? { ...row, demand_roles: null } : row);
  const unknown = dView(fullData({ ddss_totals: envelope(rows) }), "SG", "all");
  assertEq(unknown.live, true);
  assertEq(unknown.stats[0].value, null);
  assert(unknown.heroTitle.includes("demand roles not measured"), "null demand total is named as not measured");
});
check("ddss sector scope is not available, never zero", () => {
  assertEq(dView(fullData(), "SG", "mnc").state, "unavailable");
});
check("ddss country with no totals row is empty, not zero", () => {
  const data = fullData({ ddss_totals: envelope([]) });
  assertEq(dView(data, "SG", "all").state, "empty");
});
check("ddss null role_count stays null in the status mix", () => {
  const data = fullData();
  data.ddss_status.records = [{ ...fixture.bindings.ddss_status[0], role_count: null }];
  data.ddss_status.count = 1;
  const v = dView(data, "SG", "all");
  assertEq(v.composition[0].roles, null, "null role count");
});
check("ddss heatmap top-80 cut: 85 groups show 80 and report 85", () => {
  const rows = [];
  for (let i = 0; i < 85; i += 1) {
    rows.push({ country_code: "SG", skill_category_group: "G" + String(i).padStart(3, "0"), open_roles: i, gap_roles: 0, demand_index: 1, supply_readiness: 1 });
  }
  const v = dView(fullData({ ddss_skill_heatmap: envelope(rows) }), "SG", "all");
  assertEq(v.heatmap.length, 80, "shown");
  assertEq(v.heatmapTotal, 85, "total");
  assertEq(v.heatmap[0].open_roles, 84, "highest open roles first");
});

// ---- ddss_sea: failure paths ----
check("ddss missing binding is pending", () => {
  const data = fullData();
  delete data.ddss_status;
  assertEq(dView(data, "SG", "all").state, "pending");
});
check("ddss truncated binding is an error", () => {
  const data = fullData({ ddss_skill_heatmap: envelope(fixture.bindings.ddss_skill_heatmap, { truncated: true }) });
  assertEq(dView(data, "SG", "all").state, "error");
});
check("ddss unavailable binding is an error", () => {
  const data = fullData({ ddss_totals: envelope([], { status: "unavailable" }) });
  assertEq(dView(data, "SG", "all").state, "error");
});
check("ddss overdue above role count is an error", () => {
  const data = fullData();
  data.ddss_status.records = [{ ...fixture.bindings.ddss_status[0], role_count: 1, overdue_count: 2 }];
  assertEq(dView(data, "SG", "all").state, "error");
});
check("ddss gap above open roles is an error", () => {
  const data = fullData();
  data.ddss_skill_heatmap.records = [{ country_code: "SG", skill_category_group: "X", open_roles: 1, gap_roles: 2, demand_index: 1, supply_readiness: 1 }];
  assertEq(dView(data, "SG", "all").state, "error");
});
check("ddss refresh: new data replaces the old view", () => {
  const first = dView(fullData(), "SG", "all");
  const second = dView(fullData({ ddss_totals: envelope([{ ...fixture.bindings.ddss_totals[1], demand_roles: 7 }]) }), "SG", "all");
  assertEq(first.stats[0].value, 4, "first");
  assertEq(second.stats[0].value, 7, "refreshed");
});

// ---- pipeline: source structure (betty-next a62994725) ----
const sourceTabs = vm.runInContext("SOURCE_TABS", pipeline.context);
check("pipeline tabs match the six source M4 tabs, in order", () => {
  assertEq(sourceTabs.map((t) => t.label), ["Overview", "Employer Reviews", "Talent Flow & Sentiment", "Job Postings", "Signal Quality", "All charts"], "tab labels");
});
check("pipeline source panels are the literal headings read from source", () => {
  assertEq(sourceTabs[0].panels.map((p) => p.title), ["Workforce trend", "Talent flow", "Job-seeker sentiment", "Competitor watch", "Employer review pulse", "Tension signals"], "overview panels");
  assertEq(sourceTabs[3].panels.map((p) => p.title), ["Role family demand", "Skill cluster demand", "Advertised pay by role family", "Top hiring companies", "Sector tag review"], "postings panels");
  assertEq(sourceTabs[4].panels.map((p) => p.title).length, 7, "quality panel count");
});
check("pipeline source panels carry no figures and stay pending", () => {
  for (const tab of sourceTabs) {
    for (const panel of tab.panels) {
      assert(!("value" in panel) && !("count" in panel) && !("stats" in panel), "source panel " + panel.title + " carries a figure");
    }
  }
  const v = pView(fullData(), "SG", "all");
  assert(!("pending" in v), "view still carries App-invented pending panels");
});
check("pipeline has no App-invented pending headings", () => {
  assert(!/Workbook provenance|Candidate role list/.test(pipeline.html), "invented pending heading found");
});
check("pipeline DDSS tables are labelled supplemental, not source", () => {
  assert(pipeline.html.includes("Supplemental DDSS tables built by this App"), "supplemental label missing");
  assert(/Supplemental: pipeline funnel/.test(pipeline.html), "supplemental table heading missing");
});
check("pipeline tabs are keyboard-operable with roles and no inline handlers", () => {
  assert(pipeline.html.includes('role: "tab"') && pipeline.html.includes('role="tablist"'), "tab roles missing");
  assert(pipeline.html.includes('"ArrowRight"') && pipeline.html.includes('"ArrowLeft"'), "arrow-key handling missing");
});

// Source rank ordering is N/A here: insight_cards and insight_provenance are bound to the internal App only (batch2_bindings.json).

// ---- markup rules, both files ----
for (const [label, file] of [["pipeline", pipeline], ["ddss", ddss]]) {
  check(label + " app uses no innerHTML", () => {
    assert(!/\.innerHTML\b|insertAdjacentHTML|outerHTML/.test(file.html), "innerHTML-style sink found");
  });
  check(label + " app has no inline handlers and tables can scroll", () => {
    assert(!/<[^>]+\son[a-z]+\s*=/i.test(file.html), "inline handler attribute found");
    assert(file.html.includes('class: "dm-table-wrap", tabindex: "0", role: "region"'), "table wrapper is not keyboard-scrollable");
    assert(/\.dm-table-wrap\s*\{[^}]*overflow-x:\s*auto/s.test(file.html), "table wrapper does not scroll horizontally");
    assert(/\.dm-table th, \.dm-table td\s*\{[^}]*white-space:\s*nowrap/s.test(file.html), "table labels can wrap and clip columns");
  });
}

console.log("");
if (failed === 0) {
  console.log("OK " + passed + " checks passed.");
} else {
  console.log("FAILED " + failed + " of " + (passed + failed) + " checks: " + failures.join("; "));
  process.exit(1);
}
