// Synthetic source facts only. No live data or bundled private workbook is read.
// The skill_category_group strings are taxonomy labels from the mapping; every count is synthetic.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(
  pathToFileURL(process.env.PGLITE_MODULE_PATH).href
);
const query = process.env.NATIVE_QUERY;
const MAPPING = JSON.parse(process.env.NATIVE_MAPPING);
const FAMILIES = Object.keys(MAPPING);
const MAPPED = FAMILIES.filter((f) => MAPPING[f].length > 0);
const WITHHELD = FAMILIES.filter((f) => MAPPING[f].length === 0);
const OTHER = "Microsoft";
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
const read = () => db.query(query).then((r) => r.rows);
const cell = (rows, family, metric) =>
  rows.find((r) => r.payload.label === family && r.payload.metric === metric);
const group = (family, i = 0) => MAPPING[family][i];
async function baseline(perFamily = 10, unmapped = 6) {
  await reset();
  for (const family of MAPPED) await add(perFamily, group(family));
  await add(unmapped, OTHER);
}

let rows = await read();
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
check(
  MAPPED.length === 8 && WITHHELD.length === 6,
  "eight families carry a mapped value and six stay unmapped",
);

await baseline();
await add(40, OTHER, { country: "TH" });
rows = await read();
check(
  MAPPED.every(
    (f) =>
      cell(rows, f, "open").payload.count === 10 &&
      !cell(rows, f, "open").withheld,
  ),
  "each mapped family counts the roles of its value",
);
check(
  WITHHELD.every(
    (f) =>
      ["open", "critical", "over90", "share"].every(
        (m) => cell(rows, f, m).withheld,
      ) && cell(rows, f, "open").payload.count === null,
  ),
  "an unmapped family stays withheld with a null count in every cell",
);
check(
  cell(rows, "total", "open").payload.count === 86 &&
    !cell(rows, "total", "open").withheld,
  "total counts Singapore roles only, and an unmapped family does not withhold it",
);
check(
  cell(rows, "sap", "share").payload.percent === 12,
  "share divides by all Singapore roles",
);
check(
  rows.every(
    (r) =>
      r.payload.count === undefined ||
      r.payload.count === null ||
      r.payload.count <= 86,
  ),
  "another country does not reach any Singapore cell",
);

await baseline();
await add(20, "AI and Data");
await add(10, "Agile/DevOps");
await add(10, "Talent & HR");
rows = await read();
check(
  MAPPED.every((f) => cell(rows, f, "open").payload.count === 10) &&
    WITHHELD.every((f) => cell(rows, f, "open").payload.count === null),
  "a shared or unmapped value is counted in no family",
);
check(
  cell(rows, "total", "open").payload.count === 126,
  "the total still counts the roles no family counts",
);

await reset();
await add(7, "Customer");
await add(9, "Salesforce");
await add(6, "Infrastructure Engineering");
await add(8, "AWS");
await add(30, OTHER);
rows = await read();
check(
  cell(rows, "customer", "open").payload.count === 16,
  "a family with two values sums both",
);
check(
  cell(rows, "cloud", "open").payload.count === 14 &&
    !cell(rows, "cloud", "open").withheld,
  "cloud sums infrastructure engineering and AWS",
);

await reset();
await add(30, group("cloud"), { priority: "Critical", aging: 100 });
await add(4, group("testing"));
rows = await read();
check(
  cell(rows, "testing", "open").withheld &&
    cell(rows, "testing", "open").payload.count === null,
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
await add(8, group("sap"));
await add(2, OTHER);
rows = await read();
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
rows = await read();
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
await db.query(
  "update betty_workforce.demand_roles set priority='Critical' where skill_category_group=$1 and role_id in (select role_id from betty_workforce.demand_roles where skill_category_group=$1 limit 4)",
  [group("cloud")],
);
rows = await read();
check(
  cell(rows, "cloud", "critical").withheld &&
    cell(rows, "cloud", "critical").payload.count === null,
  "a metric under 5 is withheld",
);
await db.query(
  "update betty_workforce.demand_roles set priority='Low' where skill_category_group=$1",
  [group("cloud")],
);
rows = await read();
check(
  cell(rows, "cloud", "critical").withheld &&
    cell(rows, "cloud", "critical").payload.count === null,
  "a zero metric is withheld",
);
check(
  !cell(rows, "cloud", "open").withheld,
  "a withheld metric does not hide its family count",
);
await db.query(
  "update betty_workforce.demand_roles set priority='Critical' where skill_category_group=$1 and role_id in (select role_id from betty_workforce.demand_roles where skill_category_group=$1 limit 7)",
  [group("cloud")],
);
rows = await read();
check(
  cell(rows, "cloud", "critical").withheld,
  "a metric is withheld when the rest of its family is 1 to 4",
);

await baseline();
rows = await read();
check(
  cell(rows, "cloud", "share").payload.percent === 12 &&
    cell(rows, "cloud", "share").payload.count === undefined,
  "share is a percent of all Singapore roles, never a count",
);
await reset();
for (const family of MAPPED)
  await add(family === "testing" ? 4 : 10, group(family));
await add(6, OTHER);
rows = await read();
check(
  cell(rows, "total", "open").withheld &&
    cell(rows, "total", "open").payload.count === null,
  "the total is withheld when one mapped family is",
);
check(
  cell(rows, "cloud", "share").withheld &&
    cell(rows, "cloud", "share").payload.percent === null,
  "share is withheld with the total",
);
await baseline(10, 4);
rows = await read();
check(
  cell(rows, "total", "open").withheld,
  "the total is withheld when the roles outside every family number under 5",
);
await baseline(10, 0);
rows = await read();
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
