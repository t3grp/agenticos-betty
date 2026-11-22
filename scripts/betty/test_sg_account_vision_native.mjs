// Synthetic source facts only. No live data or bundled private workbook is read.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(
  pathToFileURL(process.env.PGLITE_MODULE_PATH).href
);
const { placeholder, mapped } = JSON.parse(process.env.NATIVE_QUERIES);
const FAMILIES = [
  "sap",
  "software",
  "customer",
  "solution",
  "business",
  "data",
  "cyber",
  "programme",
  "testing",
  "cloud",
  "core",
  "human",
  "agentic",
  "machine",
];
const db = new PGlite();
await db.exec(`create schema betty_workforce;
create table betty_workforce.demand_roles(role_id text primary key,country_code text,skill_category_group text,priority text,aging_days float8);`);
let checks = 0;
const check = (value, message) => {
  assert.ok(value, message);
  checks++;
};
let nextId = 0;
async function add(
  n,
  group,
  { country = "SG", priority = "Low", aging = 1 } = {},
) {
  await db.query(
    `insert into betty_workforce.demand_roles
     select 'r'||($1::int+i)::text,$2,$3,$4,$5 from generate_series(1,$6::int) i`,
    [nextId, country, group, priority, aging, n],
  );
  nextId += n;
}
async function reset() {
  await db.exec("delete from betty_workforce.demand_roles");
}
const read = (query) => db.query(query).then((r) => r.rows);
const cell = (rows, family, metric) =>
  rows.find((r) => r.payload.label === family && r.payload.metric === metric);
const group = (family) => `Synthetic ${family}`;
async function baseline(perFamily = 10, unmapped = 6) {
  await reset();
  for (const family of FAMILIES) await add(perFamily, group(family));
  await add(unmapped, "Synthetic unmapped");
}

let rows = await read(mapped);
check(
  rows.length === 14 * 4 + 3,
  "one row per family and metric, the total, the date and a scope marker",
);
check(
  rows.every((r) => r.country_code === "SG" && r.sector_scope === "all"),
  "every row is Singapore, all sectors",
);
check(
  FAMILIES.every(
    (f) =>
      cell(rows, f, "open").withheld &&
      cell(rows, f, "open").payload.count === null,
  ),
  "a family with no role is withheld, zero included",
);
check(
  rows.find((r) => r.scope_marker)?.withheld === true,
  "scope marker present and withheld",
);

await baseline();
await add(40, "Synthetic unmapped", { country: "TH" });
rows = await read(mapped);
check(
  FAMILIES.every(
    (f) =>
      cell(rows, f, "open").payload.count === 10 &&
      !cell(rows, f, "open").withheld,
  ),
  "each deck family counts the roles of its mapped value",
);
check(
  cell(rows, "total", "open").payload.count === 146 &&
    !cell(rows, "total", "open").withheld,
  "total counts Singapore roles only",
);
check(
  rows.every(
    (r) =>
      r.payload.count === undefined ||
      r.payload.count === null ||
      r.payload.count <= 146,
  ),
  "another country does not reach any Singapore cell",
);

await baseline(5);
rows = await read(placeholder);
check(
  FAMILIES.every(
    (f) =>
      cell(rows, f, "open").withheld &&
      cell(rows, f, "open").payload.count === null,
  ),
  "the placeholder mapping matches no role, so every family stays withheld",
);
check(
  cell(rows, "total", "open").withheld,
  "the total is withheld while its parts are",
);

await reset();
await add(30, group("cloud"), { priority: "Critical", aging: 100 });
await add(4, group("data"));
rows = await read(mapped);
check(
  cell(rows, "data", "open").withheld &&
    cell(rows, "data", "open").payload.count === null,
  "a count under 5 is withheld",
);
check(
  cell(rows, "cloud", "open").withheld,
  "a family is withheld when the other roles number 1 to 4",
);
check(
  !JSON.stringify(rows).includes('"count": 4') &&
    !JSON.stringify(rows).includes('"count":4'),
  "no raw suppressed count leaves SQL",
);

await reset();
await add(10, group("cloud"), { priority: "High", aging: 95 });
await add(6, group("cloud"), { priority: "Critical", aging: 10 });
await add(1, group("cloud"), { priority: "Low", aging: 90 });
await add(10, group("cloud"));
await add(8, group("data"));
await add(2, "Synthetic unmapped");
rows = await read(mapped);
check(
  cell(rows, "cloud", "open").payload.count === 27,
  "open counts every mapped role",
);
check(
  cell(rows, "cloud", "critical").payload.count === 6,
  "critical counts Critical only and leaves out High",
);
check(
  cell(rows, "cloud", "over90").payload.count === 11,
  "over 90 days counts aging of 90 or more",
);
await reset();
await add(10, group("cloud"), { priority: "Critical", aging: 95 });
await add(3, group("cloud"), { priority: "High", aging: 10 });
await add(1, group("cloud"), { priority: "Low", aging: 1 });
rows = await read(mapped);
check(
  !cell(rows, "cloud", "open").withheld,
  "the family count stays published",
);
check(
  cell(rows, "cloud", "critical").withheld &&
    cell(rows, "cloud", "critical").payload.count === null,
  "critical is withheld when the rest of its family is 4",
);
check(
  cell(rows, "cloud", "over90").withheld &&
    cell(rows, "cloud", "over90").payload.count === null,
  "over 90 days is withheld when the rest of its family is 4",
);

await baseline();
await db.exec(
  "update betty_workforce.demand_roles set priority='Critical' where role_id in (select role_id from betty_workforce.demand_roles where skill_category_group='Synthetic cloud' limit 4)",
);
rows = await read(mapped);
check(
  cell(rows, "cloud", "critical").withheld &&
    cell(rows, "cloud", "critical").payload.count === null,
  "a metric under 5 is withheld",
);
await db.exec(
  "update betty_workforce.demand_roles set priority='Low' where skill_category_group='Synthetic cloud'",
);
rows = await read(mapped);
check(
  cell(rows, "cloud", "critical").withheld &&
    cell(rows, "cloud", "critical").payload.count === null,
  "a zero metric is withheld",
);
check(
  !cell(rows, "cloud", "open").withheld,
  "a withheld metric does not hide its family count",
);
await db.exec(
  "update betty_workforce.demand_roles set priority='Critical' where skill_category_group='Synthetic cloud' and role_id in (select role_id from betty_workforce.demand_roles where skill_category_group='Synthetic cloud' limit 7)",
);
rows = await read(mapped);
check(
  cell(rows, "cloud", "critical").withheld,
  "a metric is withheld when the rest of its family is 1 to 4",
);

await baseline();
rows = await read(mapped);
check(
  cell(rows, "cloud", "share").payload.percent === 7 &&
    cell(rows, "cloud", "share").payload.count === undefined,
  "share is a percent of all Singapore roles, never a count",
);
await reset();
for (const family of FAMILIES)
  await add(family === "core" ? 4 : 10, group(family));
await add(6, "Synthetic unmapped");
rows = await read(mapped);
check(
  cell(rows, "total", "open").withheld &&
    cell(rows, "total", "open").payload.count === null,
  "the total is withheld when one family is",
);
check(
  cell(rows, "cloud", "share").withheld &&
    cell(rows, "cloud", "share").payload.percent === null,
  "share is withheld with the total",
);
await baseline(10, 4);
rows = await read(mapped);
check(
  cell(rows, "total", "open").withheld,
  "the total is withheld when the roles outside every family number under 5",
);
await baseline(10, 0);
rows = await read(mapped);
check(
  cell(rows, "total", "open").withheld,
  "the total is withheld when no role is outside the families",
);

const asOf = rows.find((r) => r.slice_key === "snapshot")?.payload.as_of;
check(
  /^\d{4}-\d{2}-\d{2}$/.test(asOf),
  "the snapshot date is published as a date",
);
check(
  rows
    .filter((r) => r.withheld && !r.scope_marker)
    .every((r) => r.payload.count == null && r.payload.percent == null),
  "a withheld row carries no number",
);
check(
  rows.every((r) => JSON.stringify(r).length < 90000),
  "records stay under 90k",
);
console.log(`${checks} account vision PGlite checks passed`);
await db.close();
