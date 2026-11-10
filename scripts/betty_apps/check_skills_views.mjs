// Node callback checks for the M3 /skills-gap and /reskilling App panels.
// Usage: node scripts/betty_apps/check_skills_views.mjs [contract-dir]
// contract-dir holds skills_app_bindings.json and fixtures/skills_composition.json, the pinned contract
// (t3grp/agenticos-betty f7bbe0e84a4f204b3f051f6f010bd515d88d9dce). Default: this folder.
// Each page's logic block runs in a vm context: no DOM, no network, no new dependency.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const contractDir = resolve(process.argv[2] ?? here);
const manifest = JSON.parse(readFileSync(join(contractDir, "skills_app_bindings.json"), "utf8"));
const fixture = JSON.parse(readFileSync(join(contractDir, "fixtures", "skills_composition.json"), "utf8"));
const views = [
  { file: "skills_gap_app.html", id: "skills-gap", title: "Skills gap" },
  { file: "reskilling_app.html", id: "reskilling", title: "Reskilling" },
];

const load = (file) => {
  const html = readFileSync(join(here, file), "utf8");
  const block = html.match(/<script id="view-logic">([\s\S]*?)<\/script>/);
  assert.ok(block, `${file} has a view-logic block`);
  const context = {};
  vm.createContext(context);
  vm.runInContext(block[1], context);
  // Plain copies, so deepEqual is not confused by vm object prototypes.
  return { html, context, plain: (v) => JSON.parse(JSON.stringify(v)) };
};

const binding = manifest.bindings.skills_readiness;
const manifestFields = Object.keys(binding.fields);
const fixtureRows = fixture.rows;
const cleanBinding = (records, extra = {}) => ({ status: "ok", records, count: records.length, truncated: false, limit: 1000, ...extra });

for (const view of views) {
  const { html, context, plain } = load(view.file);

  // Static: App callback only, text rendering, no network, no innerHTML.
  assert.match(html, /agenticos\.onData\(render\)/, `${view.file} subscribes through agenticos.onData`);
  assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/, `${view.file} makes no network calls`);
  assert.doesNotMatch(html, /innerHTML/, `${view.file} renders without innerHTML`);
  assert.match(html, new RegExp(`<h1[^>]*>${view.title}</h1>`), `${view.file} has its own title`);
  assert.match(html, new RegExp(`data-name="${view.id}"`), `${view.file} names its panel`);

  // Binding: exactly the pinned skills_readiness binding, unchanged.
  assert.deepEqual(Object.keys(plain(context.BINDINGS)), ["skills_readiness"], `${view.file} reads one binding`);
  assert.deepEqual(plain(context.BINDINGS), plain(manifest.bindings), `${view.file} binding equals the pinned manifest`);
  assert.equal(context.BINDINGS.skills_readiness.limit, 1000, `${view.file} limit is 1,000 rows`);
  assert.equal(manifestFields.length, 34, "pinned manifest has 34 fields");

  // Every column the page renders is one of the pinned fields (no invented names).
  const columnKeys = [...html.matchAll(/\{ key: "([a-z_]+)", label:/g)].map((m) => m[1]);
  assert.ok(columnKeys.length >= 6, `${view.file} renders columns`);
  for (const key of columnKeys) assert.ok(manifestFields.includes(key), `${view.file} column ${key} is a pinned field`);

  // The fixture is shaped by the pinned manifest only.
  for (const row of fixtureRows) for (const key of Object.keys(row)) assert.ok(manifestFields.includes(key), `fixture key ${key} is pinned`);

  assert.deepEqual(plain(context.VIEW), { id: view.id, title: view.title }, `${view.file} VIEW id and title`);
  const sk = (records, extra) => ({ skills_readiness: cleanBinding(records, extra) });

  // Scope semantics: country rows are country_code = code; ALL is country_code NULL (not the string 'ALL').
  const sg = context.viewState(sk(fixtureRows), "SG", "all");
  assert.equal(sg.state, "ok", `${view.file} SG ok`);
  assert.equal(sg.rows.length, 2, `${view.file} SG has its 2 country rows only`);
  assert.ok(sg.rows.every((r) => r.country_code === "SG" && r.readiness_scope === "country"), `${view.file} SG rows are country scope`);
  const all = context.viewState(sk(fixtureRows), "ALL", "all");
  assert.equal(all.rows.length, 2, `${view.file} ALL has its 2 null-country rows`);
  assert.ok(all.rows.every((r) => r.country_code === null && r.readiness_scope === "all"), `${view.file} ALL rows are all scope`);
  assert.notEqual(sg.rows[0].skill_name, undefined, `${view.file} rows keep their skill names`);

  // Real zero and not measured stay distinct in the fixture (readiness_score 0 vs null).
  const zero = sg.rows.find((r) => r.readiness_score === 0);
  const notMeasured = sg.rows.find((r) => r.readiness_score === null);
  assert.ok(zero && notMeasured, `${view.file} fixture has a measured zero and a not-measured row`);

  // Empty country is an explicit empty state, not zero figures.
  const th = context.viewState(sk(fixtureRows), "TH", "all");
  assert.equal(th.state, "empty", `${view.file} TH with no rows is empty`);
  assert.match(th.message, /Nothing was measured/, `${view.file} empty says nothing was measured`);

  // Sector: no sector-scoped rows in the source, so never fall back to country totals.
  for (const sector of ["hps", "mnc", "big"]) {
    const s = context.viewState(sk(fixtureRows), "SG", sector);
    assert.equal(s.state, "unavailable", `${view.file} sector ${sector} is unavailable`);
    assert.equal(s.rows, undefined, `${view.file} sector ${sector} shows no rows`);
  }

  // Bad input and bad binding.
  assert.equal(context.viewState(undefined, "SG", "all").state, "loading", `${view.file} loading before first data`);
  assert.equal(context.viewState({}, "XX", "all").state, "error", `${view.file} rejects an unknown country`);
  assert.equal(context.viewState({}, "SG", "bogus").state, "error", `${view.file} rejects an unknown sector`);
  assert.equal(context.viewState({}, "SG", "all").state, "error", `${view.file} missing binding is an error`);
  assert.match(context.viewState({}, "SG", "all").message, /skills_readiness binding is missing/, `${view.file} names the missing binding`);
  const unavailable = context.viewState({ skills_readiness: { ...cleanBinding([]), status: "unavailable" } }, "SG", "all");
  assert.equal(unavailable.state, "error", `${view.file} unavailable is an error`);
  assert.match(unavailable.message, /skills_readiness binding is unavailable/, `${view.file} names the unavailable binding`);
  assert.equal(context.viewState(sk(fixtureRows, { truncated: true }), "SG", "all").state, "error", `${view.file} truncated is an error`);
  assert.equal(context.viewState({ skills_readiness: { ...cleanBinding([]), count: 1001 } }, "SG", "all").state, "error", `${view.file} over 1,000 is an error`);
  assert.equal(context.viewState({ skills_readiness: { ...cleanBinding([]), records: "nope" } }, "SG", "all").state, "error", `${view.file} non-array records is an error`);

  // Refresh: the same callback data renders the same result; a second refresh stays the same.
  const first = context.viewState(sk(fixtureRows), "SG", "all");
  const second = context.viewState(sk(fixtureRows), "SG", "all");
  assert.equal(second.state, first.state, `${view.file} refresh keeps the state`);
  assert.equal(second.rows.length, first.rows.length, `${view.file} refresh keeps the rows`);
}

const [a, b] = views.map((v) => load(v.file).context.VIEW.title);
assert.notEqual(a, b, "the two views have distinct titles");

console.log(`check_skills_views: ${views.length} views, all assertions passed (contract ${contractDir.split("/").pop()})`);
