// Node callback checks for the M3 /skills-gap and /reskilling App panels.
// Runs each page's logic block in a vm context: no DOM, no network, no new dependency.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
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
  return { html, context };
};

const ok = (count = 3) => ({ status: "ok", records: [], count, truncated: false, limit: 1000 });

for (const view of views) {
  const { html, context } = load(view.file);

  // Static: the page reads only the App callback, renders with textContent, and makes no network calls.
  assert.match(html, /agenticos\.onData\(render\)/, `${view.file} subscribes through agenticos.onData`);
  assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/, `${view.file} makes no network calls`);
  assert.doesNotMatch(html, /innerHTML/, `${view.file} renders without innerHTML`);
  assert.match(html, new RegExp(`<h1[^>]*>${view.title}</h1>`), `${view.file} has its own title`);
  assert.match(html, new RegExp(`data-name="${view.id}"`), `${view.file} names its panel`);

  // Contract pending: no bindings pinned, so no data is read or shown whatever the callback receives.
  assert.deepEqual(JSON.parse(JSON.stringify(context.VIEW)), { id: view.id, title: view.title }, `${view.file} VIEW id and title`);
  assert.deepEqual(Object.keys(context.BINDINGS), [], `${view.file} pins no bindings before the contract`);
  assert.equal(context.viewState(undefined, "SG", "all").state, "loading", `${view.file} loading before first data`);
  assert.equal(context.viewState({ anything: ok() }, "SG", "all").state, "pending", `${view.file} pending while contract is unpinned`);
  assert.equal(context.viewState({ anything: ok() }, "ID", "big").state, "pending", `${view.file} pending for another scope`);
  assert.equal(context.viewState({}, "XX", "all").state, "error", `${view.file} rejects an unknown country`);
  assert.equal(context.viewState({}, "SG", "bogus").state, "error", `${view.file} rejects an unknown sector`);

  // Simulated pinned contract (test only): exercise the real binding checks.
  context.BINDINGS = { rows: { table: "test", fields: {} } };
  assert.equal(context.viewState({ rows: ok() }, "SG", "all").state, "ok", `${view.file} ok on a complete binding`);
  assert.equal(context.viewState({ rows: ok(0) }, "TH", "hps").state, "ok", `${view.file} real zero rows stay ok`);
  assert.equal(context.viewState({ rows: { ...ok(), status: "unavailable", records: [] } }, "SG", "all").state, "error", `${view.file} unavailable is an error`);
  assert.match(context.viewState({ rows: { ...ok(), status: "unavailable" } }, "SG", "all").message, /rows binding is unavailable/, `${view.file} names the unavailable binding`);
  assert.equal(context.viewState({ rows: { ...ok(), truncated: true } }, "SG", "all").state, "error", `${view.file} truncated is an error`);
  assert.equal(context.viewState({ rows: ok(1001) }, "SG", "all").state, "error", `${view.file} over 1,000 is an error`);
  assert.equal(context.viewState({ rows: { ...ok(), records: "nope" } }, "SG", "all").state, "error", `${view.file} non-array records is an error`);
  assert.equal(context.viewState({}, "SG", "all").state, "error", `${view.file} missing binding is an error`);
  assert.equal(context.viewState({ rows: ok() }, "SG", "all").state, "ok", `${view.file} refresh with the same data stays ok`);
  assert.equal(context.viewState({ rows: ok() }, "SG", "all").state, "ok", `${view.file} second refresh stays ok`);
  context.BINDINGS = {};
}

// The two panels are separate pages with separate titles, not one page under two names.
const [a, b] = views.map((v) => load(v.file).context.VIEW.title);
assert.notEqual(a, b, "the two views have distinct titles");

console.log(`check_skills_views: ${views.length} views, all assertions passed`);
