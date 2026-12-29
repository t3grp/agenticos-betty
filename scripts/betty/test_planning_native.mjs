// Synthetic source facts only. No live data or bundled private workbook is read.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(
  pathToFileURL(process.env.PGLITE_MODULE_PATH).href
);
const db = new PGlite();
const query = JSON.parse(process.env.NATIVE_QUERIES).agg_planning_native;
await db.exec(`create schema betty_workforce;
create table betty_workforce.people_current(country_code text,worker_type text,management_level text,career_level text);
create table betty_workforce.source_files(source_file_id text,source_family text,ingested_at timestamp,file_sha256 text);
create table betty_workforce.atp_hc_fact(country text,org_unit_3 text,management_level text,metric_name text,fy25 numeric,fy26 numeric,fy27 numeric,source_file_id text);
create table betty_workforce.reference_datasets(country_code text,dataset_key text,payload jsonb,is_active boolean,sector text,version int);
create table betty_workforce.m1_attrition_retention_fact(id int,country text,reinvention_partner text,management_level_group text,sup_org_l2 text,headcount numeric,voluntary_attrition_3m numeric,involuntary_attrition_3m numeric,as_of_date date);`);
let checks = 0;
const check = (value, message) => {
  assert.ok(value, message);
  checks++;
};
const read = () => db.query(query).then((r) => r.rows);
const data = (rows, slice, country = "SG") =>
  rows
    .filter((r) => r.country_code === country && r.slice_key === slice)
    .map((r) => r.payload);
const empty = await read();
check(
  empty.length === 4 && empty.every((row) => row.scope_marker && row.payload.planning === 2),
  "empty scopes publish four current planning markers",
);
await db.exec(
  "insert into betty_workforce.source_files values('new','atp_hc_fact','2026-11-16','other'),('old','atp_hc_fact','2026-01-01','other')",
);
async function fact(
  label,
  n,
  country = "SG",
  source = "new",
  metric = "Ending FTE",
) {
  await db.query(
    "insert into betty_workforce.atp_hc_fact values($1,$2,'Total',$3,$4,$4,$4,$5)",
    [country, label, metric, n, source],
  );
}
await fact("Large", 30);
await fact("Medium", 20);
await fact("private-one", 3);
await db.query(
  "insert into betty_workforce.atp_hc_fact values('SG','Total',null,'Ending FTE',53,53,53,'new')",
);
await db.exec(
  "insert into betty_workforce.people_current select 'TH','employee','6','6' from generate_series(1,8)",
);
let rows = await read();
check(
  data(rows, "currentPyramid", "TH").some(
    (p) => p.label === "Senior Manager" && p.count === 8,
  ),
  "current workforce pyramid uses employee counts",
);
check(
  data(rows, "currentPyramid", "SG").length === 0,
  "SG current pyramid reuses existing career table instead of duplicate producer",
);
check(
  !JSON.stringify(rows).includes("private-one"),
  "small partner labels removed",
);
check(
  data(rows, "partnerFte").some((p) => p.label === "Large" && p.count === 30),
  "large partner remains visible",
);
check(
  !data(rows, "partnerFte").some((p) => p.label === "Medium" && p.count === 20),
  "secondary suppression in each year",
);
check(
  !data(rows, "atpKpisV2").some((p) => p.count === 53),
  "parent total does not reveal hidden child",
);
check(
  data(rows, "partnerFte")
    .filter((p) => p._pooled)
    .every((p) => p.count === null),
  "pool below five withheld",
);
await db.exec(
  "insert into betty_workforce.atp_hc_fact values('TH','Total',null,'Ending FTE',80,75,70,'new'),('TH','Partner Example','Total','Ending FTE',20,22,24,'new'),('TH','Total',null,'Total Attrition %',12,10,8,'new'),('TH','Total',null,'Total Joiners',null,null,4,'new')",
);
rows = await read();
check(
  !data(rows, "atpKpisV2", "TH").some(
    (p) => p.metric === "Ending FTE" && ["FY25", "FY26"].includes(p.period),
  ) &&
    !data(rows, "partnerFte", "TH").some((p) => ["FY25", "FY26"].includes(p.period)) &&
    !data(rows, "atpKpisV2", "TH").some((p) => p.metric === "Total Joiners") &&
    data(rows, "atpRates", "TH").length === 0,
  "unsafe plan withholds prior Ending FTE and all attrition rates",
);
await fact("private-two", 2);
rows = await read();
check(
  data(rows, "partnerFte")
    .filter((p) => p._pooled)
    .every((p) => p.count === 5),
  "qualified count pool published",
);
check(
  data(rows, "partnerFte").some((p) => p.label === "Medium" && p.count === 20),
  "qualified pool frees secondary",
);
await fact("zero-private", 0, "MY");
rows = await read();
check(
  !JSON.stringify(rows).includes("zero-private"),
  "zero count labels pooled",
);
check(
  data(rows, "partnerFte", "MY").every((p) => p.count === null),
  "zero pool below five withheld",
);
await fact("old-private", 1234, "SG", "old");
await fact("Foreign", 8, "TH");
rows = await read();
check(
  !JSON.stringify(rows).includes("old-private"),
  "old ATP snapshot excluded",
);
check(
  data(rows, "partnerFte", "TH").some((p) => p.count === 8),
  "country isolation",
);
await db.exec(
  "insert into betty_workforce.m1_attrition_retention_fact values(1,'SG','Safe','Total','Total',30,0.04,0.02,'2026-11-16'),(2,'SG','private-attr','Total','Total',3,0.99,0.88,'2026-11-16')",
);
rows = await read();
check(
  !JSON.stringify(rows).includes("private-attr"),
  "small attrition partner label removed",
);
check(
  data(rows, "partnerAttrition").every(
    (p) => p.count === null && p.value === null,
  ),
  "small and secondary dependent rates hidden",
);
await db.exec(
  "insert into betty_workforce.m1_attrition_retention_fact values(3,'TH','Missing denominator','Total','Total',null,0.91,0.92,'2026-11-16')",
);
rows = await read();
check(
  data(rows, "partnerAttrition", "TH").every(
    (p) => p.value === null && p._withheld_fields.includes("value"),
  ),
  "unknown supporting count withholds dependent rates",
);
await db.query(
  "insert into betty_workforce.reference_datasets values('SG','m5.levers',$1,true,'all',1)",
  [
    JSON.stringify({
      levers: {
        build: {
          share: 40,
          owner: "private-person",
          label: "Private free label",
        },
        buy: { share: 30 },
        borrow: { share: 15 },
        rent: { share: 10 },
        bot: { share: 5 },
      },
    }),
  ],
);
const theme = (label, n, amount = "$1m") => ({
  t: label,
  sponsor: "private-sponsor",
  team: "private-team",
  dom: ["Cloud"],
  v: "$9b",
  q: [
    Array.from({ length: n }, (_, i) => `private-client-${i}|${amount}`),
    [],
    [],
    [],
    [],
  ],
});
await db.query(
  "insert into betty_workforce.reference_datasets values('SG','m7.themes',$1,true,'all',1)",
  [
    JSON.stringify({
      sections: [
        {
          key: "growth",
          themes: [
            theme("Safe theme", 20),
            theme("Small theme", 3),
            theme("Medium theme", 10),
            theme("MOU theme", 10, "MOU"),
            theme("Another unpriced", 10, "MOU"),
            theme("Final unpriced", 10, "MOU"),
          ],
        },
      ],
    }),
  ],
);
rows = await read();
check(
  !JSON.stringify(rows).includes("private-"),
  "owners sponsors teams deal strings and free lever labels excluded",
);
check(
  data(rows, "pipelineThemes").some(
    (p) => p.label === "Safe theme" && p.count === 20 && p.value === 20000000,
  ),
  "strict priced values summed by actual horizon",
);
check(
  !data(rows, "pipelineThemes").some((p) => p.label === "Small theme"),
  "small deal group label removed",
);
check(
  !data(rows, "pipelineThemes").some(
    (p) => p.label === "Medium theme" && p.value === 10000000,
  ),
  "money dependent on secondary count suppressed",
);
check(
  !data(rows, "pipelineThemes").some((p) => p.label === "MOU theme"),
  "unpriced MOU not converted to zero",
);
const planHidden = (result) =>
  data(result, "leversV2").length === 0 &&
  !data(result, "atpKpisV2").some((p) => p.metric === "Total Joiners");
check(planHidden(rows), "missing joiner denominator blocks shares");
await fact("Additional", 190);
await db.exec(`
  update betty_workforce.atp_hc_fact set fy27=245
  where country='SG' and org_unit_3='Total' and metric_name='Ending FTE';
  insert into betty_workforce.atp_hc_fact values('SG','Total',null,'Total Joiners',null,null,37,'new');
`);
check(planHidden(await read()), "small allocation hides the complete set");
await db.exec("update betty_workforce.atp_hc_fact set fy27=241 where metric_name='Total Joiners'");
check(planHidden(await read()), "small carried complement hides the complete set");
await db.exec("update betty_workforce.atp_hc_fact set fy27=240 where metric_name='Total Joiners'");
await db.exec(`
  insert into betty_workforce.atp_hc_fact values
    ('SG','Total',null,'Total Attrition %',12,10,8,'new'),
    ('SG','Total',null,'Total Attrition',53,52,51,'new'),
    ('SG','Total',null,'Voluntary Attrition',45,40,35,'new');
`);
rows = await read();
check(
  data(rows, "leversV2").length === 5 &&
    data(rows, "leversV2").find((p) => p.label === "Build")?.value === 40 &&
    data(rows, "atpKpisV2").some((p) => p.metric === "Total Joiners" && p.count === 240) &&
    !rows.some((r) => ["levers", "atpKpis"].includes(r.slice_key)) &&
    !JSON.stringify(rows).includes("private-"),
  "safe plan releases all five scalar shares and target without legacy payloads",
);
check(
  data(rows, "atpKpisV2", "SG").some(
    (p) => p.metric === "Ending FTE" && ["FY25", "FY26"].includes(p.period),
  ),
  "safe-plan country retains prior Ending FTE",
);
const ratePeriods = (result) =>
  data(result, "atpRates", "SG")
    .map((p) => [p.period, p.value])
    .sort(([a], [b]) => a.localeCompare(b));
check(
  JSON.stringify(ratePeriods(rows)) ===
    JSON.stringify([
      ["FY25", 0.12],
      ["FY26", 0.1],
      ["FY27", 0.08],
    ]),
  "safe-plan country emits exactly three supported ATP rates",
);
await db.exec(`
  update betty_workforce.atp_hc_fact set fy26=50 where metric_name='Total Attrition';
  update betty_workforce.atp_hc_fact set fy26=47 where metric_name='Voluntary Attrition';
`);
rows = await read();
check(
  JSON.stringify(ratePeriods(rows)) ===
    JSON.stringify([
      ["FY25", 0.12],
      ["FY27", 0.08],
    ]),
  "ATP rate with a below-five complementary count is omitted",
);
await db.exec(`
  update betty_workforce.atp_hc_fact set fy26=52 where metric_name='Total Attrition';
  update betty_workforce.atp_hc_fact set fy26=40 where metric_name='Voluntary Attrition';
  update betty_workforce.atp_hc_fact set fy27=null where metric_name='Total Attrition';
`);
rows = await read();
check(
  JSON.stringify(ratePeriods(rows)) ===
    JSON.stringify([
      ["FY25", 0.12],
      ["FY26", 0.1],
    ]),
  "ATP rate with a missing supporting count is omitted",
);
await db.exec(
  "update betty_workforce.atp_hc_fact set fy27=51 where metric_name='Total Attrition'",
);
await db.exec(`
  update betty_workforce.reference_datasets
  set payload=jsonb_set(payload, '{levers,bot,share}', '4'::jsonb)
  where dataset_key='m5.levers';
`);
check(planHidden(await read()), "non-normalized shares cannot create a partial allocation");
await db.exec(`
  update betty_workforce.reference_datasets
  set payload=payload #- '{levers,bot}' where dataset_key='m5.levers';
`);
check(planHidden(await read()), "missing lever blocks other shares");
await db.query(
  "insert into betty_workforce.atp_hc_fact values('ID','Total',null,'Total Attrition %',30,30,30,'new')",
);
rows = await read();
check(
  data(rows, "atpRates", "ID").every((p) => p.value === null),
  "missing ATP supporting count withholds rate",
);
await db.query(
  "insert into betty_workforce.atp_hc_fact values('ID','Total',null,'Total Attrition',53,53,53,'new'),('ID','Total',null,'Voluntary Attrition',50,50,50,'new')",
);
rows = await read();
check(
  data(rows, "atpRates", "ID").length === 0,
  "complementary attrition rates cannot restore suppressed totals",
);
await db.exec(
  "delete from betty_workforce.reference_datasets where dataset_key='m7.themes'",
);
const sections = Array.from({ length: 2200 }, (_, i) => ({
  key: `category-${i}`,
  themes: Array.from({ length: 5 }, (_, j) => theme(`Theme ${i}-${j}`, 5)),
}));
await db.query(
  "insert into betty_workforce.reference_datasets values('SG','m7.themes',$1,true,'all',2)",
  [JSON.stringify({ sections })],
);
await db.exec(
  "insert into betty_workforce.atp_hc_fact select 'SG','Partner '||i,'Total','Ending FTE',5,5,5,'new' from generate_series(1,2200) i",
);
rows = await read();
check(
  rows.length < 200,
  "over 2000 source categories and partners fit bounded output",
);
check(
  data(rows, "themeMap").length <= 13,
  "theme category output bounded with tail",
);
check(
  data(rows, "pipelineThemes").length <= 49,
  "pipeline theme output bounded with tail",
);
check(
  rows.every((row) => JSON.stringify(row).length < 90000),
  "serialized aggregate records stay under 90k",
);
check(
  data(rows, "themeMap").reduce((sum, p) => sum + (p.count ?? 0), 0) === 11000,
  "top-N tail preserves safe theme counts",
);
await db.query(
  "insert into betty_workforce.atp_hc_fact values('TH',$1,'Total','Ending FTE',50,50,50,'new')",
  ["X".repeat(91000)],
);
await assert.rejects(read(), /record exceeds safe size/);
checks++;
console.log(
  `${checks} planning PGlite checks passed; bounded synthetic output ${rows.length} records; largest ${Math.max(...rows.map((r) => JSON.stringify(r).length))} bytes`,
);
await db.close();
