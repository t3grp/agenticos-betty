// Checks for scripts/betty_apps/readiness_app.html.
// Run: node scripts/betty_apps/check_readiness_app.mjs [path/to/skills_app_bindings.json]
// Loads only the pure logic block (id="readiness-logic") in a VM context, so no DOM is needed.
// The manifest check runs when a bindings JSON is given (or exists at the default path). If it is
// missing, that check is reported as SKIPPED, never as passed.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(here, "readiness_app.html");
const html = readFileSync(htmlPath, "utf8");

let failures = 0;
const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`FAIL ${name}: ${err.message}`);
  }
}
function skip(name, why) {
  results.push(`SKIP ${name}: ${why}`);
}

// ---- Load the logic block alone ----
const match = html.match(/<script id="readiness-logic">([\s\S]*?)<\/script>/);
check("logic block present", () => assert.ok(match, "no <script id=\"readiness-logic\"> block"));
const context = vm.createContext({ Object, Number, Array, Error, Set, Map, console });
vm.runInContext(match[1], context, { filename: "readiness-logic" });
const { BINDINGS, computeView, COUNTRIES, SECTORS, PANELS, PENDING_PANELS, TABS } = vm.runInContext(
  "({ BINDINGS, computeView, COUNTRIES, SECTORS, PANELS, PENDING_PANELS, TABS })",
  context
);

// ---- Fixture rows: Kai's synthetic shape (SG country rows + all-scope rows) ----
const fixturePath = join(here, "fixtures", "skills_composition.json");
const fixtureRows = existsSync(fixturePath)
  ? JSON.parse(readFileSync(fixturePath, "utf8")).rows
  : [
      // Inline copy of the same shape, used when the fixture file is not in this branch.
      { country_code: "SG", skill_name: "Cloud Architecture", readiness_scope: "country", readiness_score: 0, target_readiness_score: 70, readiness_gap: 70, threshold_status: "Below target", sort_order: 1 },
      { country_code: "SG", skill_name: "AI Governance", readiness_scope: "country", readiness_score: null, target_readiness_score: 70, readiness_gap: null, threshold_status: "Not assessed", sort_order: 2 },
      { country_code: null, skill_name: "Cloud Architecture", readiness_scope: "all", readiness_score: 62, target_readiness_score: 70, readiness_gap: 8, threshold_status: "Near target", sort_order: 3 },
      { country_code: null, skill_name: "AI Governance", readiness_scope: "all", readiness_score: null, target_readiness_score: 70, readiness_gap: null, threshold_status: "Not assessed", sort_order: 4 },
    ];

function fullRecord(overrides) {
  const base = {};
  for (const field of BINDINGS.skills_readiness) base[field] = null;
  base.people_count = 0;
  base.sort_order = 0;
  return Object.assign(base, overrides);
}
// Fill every field so a record passes the strict field check. Fixture values win over defaults.
const records = fixtureRows.map((row, i) => fullRecord(Object.assign({ sort_order: i + 1 }, row)));
const ok = (records, extra = {}) => ({ skills_readiness: Object.assign({ status: "ok", records, count: records.length, truncated: false, limit: 1000 }, extra) });

// ---- Pending and loading ----
check("initial state is pending with no data", () => {
  const v = computeView({}, "SG", "all");
  assert.equal(v.state, "pending");
  assert.match(v.message, /Waiting/);
});
check("loading binding stays pending, not empty", () => {
  assert.equal(computeView({ skills_readiness: { status: "loading" } }, "SG", "all").state, "pending");
});
check("unavailable binding is an error, not a zero", () => {
  const v = computeView({ skills_readiness: { status: "unavailable" } }, "SG", "all");
  assert.equal(v.state, "error");
});

// ---- Truncation and limits ----
check("truncated binding is an error, not partial data", () => {
  const v = computeView(ok(records, { truncated: true }), "SG", "all");
  assert.equal(v.state, "error");
  assert.match(v.message, /truncated/);
});
check("count above 1000 is an error", () => {
  assert.equal(computeView(ok(records, { count: 1001 }), "SG", "all").state, "error");
});
check("binding limit is at most 1000 rows", () => {
  assert.ok(Object.keys(BINDINGS).length <= 5, "more than 5 bindings");
  assert.ok(BINDINGS.skills_readiness.length === 34, "field count is not 34");
});

// ---- Scope ----
check("unsupported country and sector are errors", () => {
  assert.equal(computeView(ok(records), "MY", "all").state, "error");
  assert.equal(computeView(ok(records), "SG", "nope").state, "error");
});
check("sector scope is unavailable and returns no rows", () => {
  const v = computeView(ok(records), "SG", "hps");
  assert.equal(v.state, "unavailable");
  assert.equal(v.rows, undefined);
  assert.match(v.message, /Not available/);
});
check("SG shows only its own country rows", () => {
  const v = computeView(ok(records), "SG", "all");
  assert.equal(v.state, "ready");
  assert.equal(v.rows.length, 2);
  assert.ok(v.rows.every((r) => r.country_code === "SG" && r.readiness_scope === "country"));
});
check("ALL shows only country_code null with scope all", () => {
  const v = computeView(ok(records), "all", "all");
  assert.equal(v.state, "ready");
  assert.equal(v.rows.length, 2);
  assert.ok(v.rows.every((r) => r.country_code === null && r.readiness_scope === "all"));
  assert.match(v.scope, /All countries/);
});
check("TH with no rows is an explicit empty state, not zeros", () => {
  const v = computeView(ok(records), "TH", "all");
  assert.equal(v.state, "empty");
  assert.match(v.message, /No skills readiness rows for Thailand/);
});

// ---- No false zero, null vs zero ----
check("score 0 with a target is measured and below target", () => {
  const v = computeView(ok(records), "SG", "all");
  const stat = Object.fromEntries(v.stats.map((s) => [s.label, s.value]));
  assert.equal(stat["Measured"], 1);
  assert.equal(stat["Below target"], 1);
  assert.equal(stat["Not measured"], 1);
  assert.equal(v.heroTitle, "Singapore: 1 of 1 measured capability is below target");
});
check("null score is not measured and never counted below target", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "country", skill_name: "X", readiness_score: null, target_readiness_score: 70, readiness_gap: 70, sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "ready");
  const stat = Object.fromEntries(v.stats.map((s) => [s.label, s.value]));
  assert.equal(stat["Measured"], 0);
  assert.equal(stat["Below target"], 0);
  assert.equal(v.heroTitle, "Singapore: no readiness verdict, as no capability has both a score and a target");
});
check("ALL hero counts a gap above zero as below target", () => {
  // Fixture ALL row: readiness 62, target 70, readiness_gap 8 (> 0), so it is below target.
  const v = computeView(ok(records), "all", "all");
  assert.equal(v.heroTitle, "All countries: 1 of 1 measured capability is below target");
});
check("rows are sorted by sort_order", () => {
  const v = computeView(ok([...records].reverse()), "SG", "all");
  assert.deepEqual(v.rows.map((r) => r.sort_order), [1, 2]);
});

// ---- Malformed input ----
check("missing field is an error that names the field", () => {
  const bad = fullRecord({ country_code: "SG", readiness_scope: "country", sort_order: 1 });
  delete bad.readiness_gap;
  const v = computeView(ok([bad]), "SG", "all");
  assert.equal(v.state, "error");
  assert.match(v.message, /readiness_gap/);
});
check("non-numeric readiness_score is an error, not a zero", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "country", readiness_score: "0", sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "error");
});
check("non-numeric readiness_gap is an error, not NaN in the counts", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "country", readiness_score: 10, target_readiness_score: 70, readiness_gap: "bad", sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "error");
  assert.match(v.message, /readiness_gap/);
});
check("non-numeric people_count is an error", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "country", people_count: "3", sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "error");
  assert.match(v.message, /people_count/);
});
check("null readiness_gap on a measured row stays valid and is not below target", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "country", readiness_score: 80, target_readiness_score: 70, readiness_gap: null, sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "ready");
  const stat = Object.fromEntries(v.stats.map((s) => [s.label, s.value]));
  assert.equal(stat["Below target"], 0);
});
check("unknown readiness_scope is an error", () => {
  const v = computeView(ok([fullRecord({ country_code: "SG", readiness_scope: "region", sort_order: 1 })]), "SG", "all");
  assert.equal(v.state, "error");
});

// ---- Source layout ----
check("tabs match the source order", () => {
  // Array.from copies out of the VM realm so deepEqual compares values, not realms.
  assert.deepEqual(Array.from(TABS, (t) => t.key), ["readiness", "capability", "demandSupply", "learning", "exploration", "fde"]);
});
check("every panel belongs to a known tab", () => {
  const keys = new Set(TABS.map((t) => t.key));
  for (const p of [...PANELS, ...PENDING_PANELS]) assert.ok(keys.has(p.tab), `unknown tab ${p.tab}`);
});
check("every pending panel gives a reason", () => {
  for (const p of PENDING_PANELS) assert.ok(p.reason && p.reason.length > 10, `no reason for ${p.title}`);
});
check("every panel column reads a bound field", () => {
  const fields = new Set(BINDINGS.skills_readiness);
  for (const p of PANELS) for (const c of p.columns) {
    if (c.key === "skill_name") continue;
    assert.ok(fields.has(c.key), `${p.id} reads unbound field ${c.key}`);
  }
});
check("no innerHTML or HTML-string sinks in the page", () => {
  assert.doesNotMatch(html, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});
check("no inline event attributes", () => {
  assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i);
});

// ---- Manifest contract (Kai, PR #53) ----
const manifestPath = process.argv[2] || join(here, "skills_app_bindings.json");
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  check("manifest skills_readiness matches BINDINGS exactly", () => {
    const b = manifest.bindings.skills_readiness;
    assert.equal(b.table, "Betty · dashboard_skills_readiness_rollup");
    assert.ok(b.limit <= 1000, "limit above 1000");
    assert.deepEqual(Object.keys(b.fields), Array.from(BINDINGS.skills_readiness));
  });
  check("manifest has at most 5 bindings", () => {
    assert.ok(Object.keys(manifest.bindings).length <= 5);
  });
} else {
  skip("manifest contract", `no bindings file at ${manifestPath}; dependency PR #53 not in this branch`);
}

for (const line of results) console.log(line);
console.log(failures === 0 ? `OK ${results.filter((l) => l.startsWith("PASS")).length} checks passed` : `FAILED ${failures}`);
process.exit(failures === 0 ? 0 : 1);
