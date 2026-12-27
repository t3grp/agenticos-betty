// Synthetic source-shaped PostgreSQL fixtures. No live rows are read.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(
  pathToFileURL(process.env.PGLITE_MODULE_PATH).href
);
const db = new PGlite();
const queries = JSON.parse(process.env.NATIVE_QUERIES);
const combined = Object.values(queries).join("\n");
const tables = [
  ...new Set(
    [...combined.matchAll(/betty_workforce\.(\w+)/g)].map((m) => m[1]),
  ),
];
// Empty source-shaped tables let the full projection compile without live reads.
const isNumeric = (c) =>
  /(?:_count$|^candidate_count$|rate$|ratio$|share$|score$|_confidence$|^salary_min$|^salary_max$|^net_change$|^rank_order$|^metric_value$|^actual_value$|^expected_value$|^talent_flow_share$|^rating_|^aging_days$)/.test(
    c,
  );
const isBool = (c) =>
  /(?:flag|human_review_required|is_current_job|is_overdue|is_priority_account|is_active)/.test(
    c,
  );
const isDate = (c) =>
  /(?:snapshot_date|ingested_at|as_of_date|job_posted_date|review_datetime|reviewed_at)/.test(
    c,
  );
await db.exec("create schema betty_workforce");
const tableAliases = new Map();
for (const m of combined.matchAll(
  /(?:from|join) betty_workforce\.(\w+)\s+(\w+)/g,
)) {
  if (["where", "using", "group", "order"].includes(m[2])) continue;
  if (!tableAliases.has(m[1])) tableAliases.set(m[1], new Set());
  tableAliases.get(m[1]).add(m[2]);
}
const ids = {
  market_sources: ["market_source_id"],
  job_postings: ["job_posting_id", "market_source_id", "market_company_id"],
  job_posting_skills: ["job_posting_id"],
  market_companies: ["market_company_id"],
  sector_classifications: ["job_posting_id"],
  role_skill: ["role_id"],
  supply_pipeline: ["role_id", "candidate_count", "deal_client_group"],
};
for (const table of tables) {
  const own = new Set(ids[table] ?? []);
  if (table === "ddss_demand_acceptance_matrix")
    for (const c of ["check_name", "actual_value", "expected_value"])
      own.add(c);
  if (table === "source_files")
    for (const c of [
      "source_file_id",
      "snapshot_date",
      "source_family",
      "ingested_at",
    ])
      own.add(c);
  if (table === "raw_workbook_rows") own.add("source_file_id");
  if (table.startsWith("m4_")) own.add("m4_batch_id");
  for (const alias of tableAliases.get(table) ?? [])
    for (const m of combined.matchAll(
      new RegExp(`\\b${alias}\\.([a-z_][a-z0-9_]*)`, "g"),
    ))
      own.add(m[1]);
  if (table === "demand_roles")
    for (const c of [
      "role_id",
      "country_code",
      "priority",
      "role_status",
      "fulfillment_channel",
      "cluster",
      "role_job_family_group",
      "is_overdue",
      "skill_category_group",
      "is_priority_account",
      "aging_days",
      "deal_client_group",
    ])
      own.add(c);
  await db.exec(
    `create table betty_workforce.${table} (${[...own].map((c) => `"${c}" ${c === "source_row_payload" || c === "payload" ? "jsonb" : isBool(c) ? "boolean" : isDate(c) ? "date" : isNumeric(c) ? "numeric" : "text"}`).join(",")})`,
  );
}
let checks = 0;
const check = (v, m) => {
  assert.ok(v, m);
  checks++;
};
const read = (name) => db.query(queries[name]).then((r) => r.rows);
const ddss = () => read("agg_ddss_native");
const data = (rows, slice, country = "SG") =>
  rows
    .filter((r) => r.country_code === country && r.slice_key === slice)
    .map((r) => r.payload);
async function roles(label, n, country = "SG") {
  for (let i = 0; i < n; i++)
    await db.query(
      "insert into betty_workforce.demand_roles(role_id,country_code,role_status,fulfillment_channel,cluster,role_job_family_group,priority,is_overdue) values($1,$2,$3,$4,$5,$5,'High',false)",
      [`${country}-${label}-${i}`, country, label, label, label],
    );
}
check(
  (await ddss()).filter((r) => r.scope_marker).length === 4,
  "empty scope markers",
);
await roles("Large", 30);
await roles("Medium", 20);
let rows = await ddss();
const total = (rows, country = "SG") => data(rows, "totals", country)[0];
check(
  total(rows).demand_roles === 50 &&
    total(rows).safe_total_version === "ddss-safe-total-v1" &&
    total(rows).total_complete === true,
  "complete disjoint role groups permit the country total",
);
await db.exec(
  "update betty_workforce.demand_roles set role_job_family_group='Medium' where role_id='SG-Large-0'",
);
check(
  total(await ddss()).demand_roles === null,
  "a single small intersection blocks the total even when both margins qualify",
);
await db.exec(
  "update betty_workforce.demand_roles set role_job_family_group=null where role_id='SG-Large-0'",
);
check(total(await ddss()).demand_roles === null, "missing family denies the country total");
await db.exec(
  "update betty_workforce.demand_roles set role_job_family_group='Large' where role_id='SG-Large-0'",
);
await roles("private-one", 3);
rows = await ddss();
check(!JSON.stringify(rows).includes("private-one"), "small labels removed");
check(
  total(rows).demand_roles === null && total(rows)._withheld_fields.includes("demand_roles"),
  "a small group suppresses the country total and marks the field",
);
await roles("private-two", 2);
rows = await ddss();
check(total(rows).demand_roles === null, "pooling cannot qualify two small families");
check(
  data(rows, "gapFunnel").every((r) => r.role_count === null),
  "deferred breakdowns stay masked including large and pooled cells",
);
await roles("TH only", 5, "TH");
rows = await ddss();
check(total(rows, "TH").demand_roles === 5, "exact threshold qualifies independently");
check(
  rows.every((r) => r.sector_scope === "all"),
  "sector scope does not invent sector data",
);
check(!("overdue_roles" in total(rows, "TH")), "no other totals are published");
const market = await read("agg_market_native");
check(
  market.filter((r) => r.scope_marker).length === 4,
  "all Market source families compile and empty markers survive",
);
await db.query(
  "insert into betty_workforce.m4_market_ingestion_batches(m4_batch_id,source_family,source_country,approval_status) values('reviews','glassdoor_reviews','SG','approved')",
);
for (let i = 0; i < 33; i++)
  await db.query(
    "insert into betty_workforce.m4_glassdoor_reviews(m4_batch_id,country_code,review_id,review_datetime,is_current_job,rating_overall,rating_work_life_balance,approval_status,source_file_name,as_of_date) values('reviews','SG',$1,'2026-10-01',$2,4,4,'approved','full.csv','2026-10-01')",
    [String(i), i >= 30],
  );
async function postings(family, n, currency = "SGD") {
  for (let i = 0; i < n; i++) {
    const id = family + currency + i;
    await db.query(
      "insert into betty_workforce.market_sources(market_source_id,source_country,source_name,source_type) values($1,'SG','source','job_board')",
      [id],
    );
    await db.query(
      "insert into betty_workforce.job_postings(job_posting_id,market_source_id,role_family,salary_currency,salary_min,salary_max,job_status,synthetic_data_flag,job_title_raw) values($1,$1,$2,$3,10000,12000,'active',false,$2)",
      [id, family, currency],
    );
  }
}
await postings("Large pay", 30, "USD");
await postings("private-pay", 3, "SGD");
let salaryRows = await read("agg_market_native");
check(
  !data(salaryRows, "salaryBands").some(
    (p) => p.role_family === "Large pay" && p.pay_posting_count === 30,
  ),
  "cross-currency pay complement receives secondary suppression",
);
check(
  !JSON.stringify(salaryRows).includes("private-pay"),
  "small pay group label removed",
);
await postings("private-pay-two", 2, "MYR");
salaryRows = await read("agg_market_native");
check(
  data(salaryRows, "salaryBands").find((p) => p._pooled)?.pay_posting_count ===
    5,
  "qualifying cross-currency pay count pool retained without pooled quartiles",
);
let populatedMarket = await read("agg_market_native");
let segments = data(populatedMarket, "glassdoorSegments");
check(
  !segments.some((p) => p.segment === "current" && p.review_count === 3),
  "current three-review count hidden",
);
check(
  !(
    segments.some((p) => p.segment === "all" && p.review_count === 33) &&
    segments.some((p) => p.segment === "former" && p.review_count === 30)
  ),
  "Glassdoor total minus former cannot expose current small count",
);
check(
  !JSON.stringify(populatedMarket).includes("full.csv"),
  "review source file names excluded",
);
check(
  !populatedMarket.some((r) => JSON.stringify(r.payload).includes("review_id")),
  "no individual review identifiers exported",
);
await roles("country-private", 2, "MY");
rows = await ddss();
check(
  total(rows, "TH").demand_roles === 5 && total(rows, "MY").demand_roles === null,
  "another country's small count does not suppress TH",
);
for (let i = 0; i < 5; i++)
  await db.query(
    "insert into betty_workforce.demand_roles(role_id,country_code,role_status) values('long','SG',$1)",
    ["X".repeat(91000)],
  );
await assert.rejects(ddss(), /record exceeds safe size/);
checks++;
await db.exec("delete from betty_workforce.demand_roles");
await db.exec(
  "insert into betty_workforce.demand_roles(role_id,country_code,role_status) select i::text,'SG','state-'||i::text from generate_series(1,1001) i cross join generate_series(1,5) j",
);
await assert.rejects(ddss(), /paging bound/);
checks++;
await db.exec("delete from betty_workforce.demand_roles");
await db.exec(
  "insert into betty_workforce.demand_roles(role_id,country_code,role_status) select country||i::text,country,'state-'||i::text from (values('SG'),('TH')) c(country) cross join generate_series(1,600) i cross join generate_series(1,5) j",
);
await assert.rejects(ddss(), /paging bound/);
checks++;
await db.exec("delete from betty_workforce.demand_roles");
for (let i = 0; i < 3; i++)
  await db.query(
    "insert into betty_workforce.demand_roles(role_id,country_code,role_status,fulfillment_channel,priority,aging_days) values($1,'SG','GAP','Recruiting','High',45)",
    [String(i)],
  );
rows = await ddss();
check(
  data(rows, "actionSignals")
    .filter((p) => p._pooled)
    .every((p) => p.role_count === null),
  "overlapping action cohorts cannot become an invented count pool",
);
await db.query(
  "insert into betty_workforce.m4_market_ingestion_batches(m4_batch_id,source_family,source_country,approval_status) values('ranked','market','SG','approved')",
);
for (const signal of ["skills", "titles"])
  for (const label of ["private-a", "private-b"])
    await db.query(
      "insert into betty_workforce.m4_ranked_signals(m4_batch_id,country_code,signal_type,label,value_count,approval_status) values('ranked','SG',$1,$2,3,'approved')",
      [signal, label],
    );
populatedMarket = await read("agg_market_native");
const rankedPools = populatedMarket.filter(
  (r) =>
    r.country_code === "SG" &&
    r.slice_key === "rankedSignals" &&
    r.payload._pooled,
);
check(
  rankedPools.length === 2 &&
    new Set(rankedPools.map((r) => r.row_key)).size === 2,
  "separate signal type pools retain unique safe keys",
);
check(
  rankedPools.every(
    (r) =>
      ["skills", "titles"].includes(r.payload.signal_type) &&
      r.payload.value_count === 6,
  ),
  "pooled signals retain source group and qualifying count",
);
rows = await ddss();
check(
  data(rows, "glassdoorEmployeeViews").length === 0,
  "DDSS cannot export market review families",
);
const employeeViews = data(populatedMarket, "glassdoorEmployeeViews");
check(
  employeeViews.every((p) => !("review_id" in p)),
  "employee viewpoints contain aggregate fields only",
);
check(
  !employeeViews.some(
    (p) => p.review_count === 33 && p.former_review_count === 30,
  ),
  "employee viewpoint complementary counts cannot expose current three",
);
check(
  employeeViews.every(
    (p) =>
      p.current_review_count !== null ||
      p._withheld_fields.includes("current_review_count"),
  ),
  "complementary cell metadata marks hidden counts",
);
await db.query(
  "insert into betty_workforce.reference_datasets(dataset_key,country_code,sector,is_active,version,payload) values('m4.glassdoor-benchmark','SEA','all',true,'1',$1)",
  [
    JSON.stringify({
      source: { minReviews: 30, actor: "private-actor" },
      countries: [
        {
          countryCode: "GB",
          reviewCount: 33,
          currentReviewCount: 3,
          formerReviewCount: 30,
          overall: 4,
        },
        {
          countryCode: "US",
          reviewCount: 40,
          currentReviewCount: 20,
          formerReviewCount: 20,
          overall: 4.2,
        },
        {
          countryCode: "SG",
          reviewCount: 100,
          currentReviewCount: 50,
          formerReviewCount: 50,
          overall: 5,
        },
      ],
    }),
  ],
);
populatedMarket = await read("agg_market_native");
const benchmark = data(populatedMarket, "glassdoorGlobalBenchmark");
check(
  benchmark.some(
    (p) =>
      p.country_code === "US" && p.overall_avg === 4.2 && p.min_reviews === 30,
  ),
  "approved reference benchmark scalar projection",
);
check(
  !benchmark.some((p) => p.country_code === "SG"),
  "live country excluded from reference benchmark",
);
check(
  !benchmark.some(
    (p) => p.country_code === "GB" && p.former_review_count === 30,
  ),
  "benchmark complementary count suppressed",
);
check(
  !JSON.stringify(populatedMarket).includes("private-actor"),
  "benchmark source metadata excluded",
);
// More than 2,000 source groups must fit one bounded import across all countries.
const panelsBeforeBound = new Set(
  populatedMarket.map((r) => `${r.country_code}/${r.slice_key}`),
);
await db.exec(`
  insert into betty_workforce.m4_ranked_signals(
    m4_batch_id,country_code,signal_type,label,value_count,approval_status
  )
  select 'ranked',country,'bounded','signal-'||lpad(i::text,4,'0'),5,'approved'
  from (values('SG'),('TH'),('MY'),('ID')) c(country)
  cross join generate_series(1,600) i
`);
await db.exec(`
  insert into betty_workforce.m4_ranked_signals(
    m4_batch_id,country_code,signal_type,label,value_count,approval_status
  )
  select 'ranked',country,'bounded','largest',100,'approved'
  from (values('SG'),('TH'),('MY'),('ID')) c(country)
`);
const boundedMarket = await read("agg_market_native");
check(
  boundedMarket.length < 2000,
  "all-country Market output fits paging bound",
);
for (const panel of panelsBeforeBound)
  check(
    boundedMarket.some((r) => `${r.country_code}/${r.slice_key}` === panel),
    `existing panel retained: ${panel}`,
  );
for (const country of ["SG", "TH", "MY", "ID"]) {
  const signals = data(boundedMarket, "rankedSignals", country);
  check(signals.length <= 13, `${country} signal panel remains bounded`);
  check(
    signals.some((p) => p.label === "largest" && p.value_count === 100),
    `${country} largest signal retained`,
  );
  check(
    signals.reduce((sum, p) => sum + (p.value_count ?? 0), 0) ===
      (country === "SG" ? 3112 : 3100),
    `${country} visible and pooled signal totals retained`,
  );
  check(
    signals.some((p) => p._pooled && p.label === "Other (<5 each)"),
    `${country} omitted signals have an explicit pool`,
  );
}
check(
  data(boundedMarket, "rankedSignals").filter(
    (p) => p._pooled && ["skills", "titles"].includes(p.signal_type),
  ).length === 2 &&
    data(boundedMarket, "rankedSignals")
      .filter((p) => p._pooled && ["skills", "titles"].includes(p.signal_type))
      .every((p) => p.value_count === 6),
  "existing qualifying subgroup pools retain their totals after bounding",
);
// Pipeline and Clients reuse this exact projection, rather than a separate client dataset.
for (const country of ["SG", "TH", "MY", "ID"]) {
  const scoped = boundedMarket.filter((r) => r.country_code === country);
  for (const slice of new Set(scoped.map((r) => r.slice_key)))
    check(
      scoped.filter((r) => r.slice_key === slice).length <= 13,
      `${country}/${slice} respects top twelve plus pooled Other`,
    );
}
for (const row of boundedMarket) {
  const imported = Object.fromEntries(
    Object.entries(row).map(([key, value], index) => [
      `00000000-0000-0000-0000-${String(index + 1).padStart(12, "0")}`,
      key === "payload" ? JSON.stringify(value) : value,
    ]),
  );
  check(
    Buffer.byteLength(JSON.stringify(imported)) < 90000,
    "Pipeline/Clients reused aggregate record fits Tables byte bound",
  );
}
check(
  boundedMarket.every((r) => r.sector_scope === "all"),
  "Pipeline/Clients publish no sector subtotals for cross-scope subtraction",
);
check(
  !Object.values(queries).some((q) => /betty_workforce\.people\b/.test(q)),
  "Pipeline/Clients projection does not read person-derived client records",
);
const boundedAgain = await read("agg_market_native");
assert.deepEqual(
  boundedAgain.map(({ snapshot_at: _snapshot_at, ...r }) => r),
  boundedMarket.map(({ snapshot_at: _snapshot_at, ...r }) => r),
  "equal counts use deterministic selection and keys",
);
checks++;
await db.exec(`
  insert into betty_workforce.m4_ranked_signals(
    m4_batch_id,country_code,signal_type,label,value_count,approval_status
  ) values ('ranked','TH','bounded','private-tail',3,'approved'),
    ('ranked','MY','bounded','unknown-tail',null,'approved')
`);
const suppressedTail = await read("agg_market_native");
for (const country of ["TH", "MY"]) {
  const pool = data(suppressedTail, "rankedSignals", country).find(
    (p) => p._pooled,
  );
  check(
    pool.value_count === null && pool._withheld_fields.includes("value_count"),
    `${country} tail cannot recover a suppressed or unknown count`,
  );
}
check(
  !JSON.stringify(suppressedTail).includes("private-tail"),
  "bounded output keeps small labels private",
);
// Clients uses sector coverage, not ranked signals. Exercise its actual three slices.
await db.exec(`
  insert into betty_workforce.market_sources(market_source_id,source_country,source_name,source_type)
  select 'client-source-'||i,'TH','Client aggregate source '||i,'job_board'
  from generate_series(1,5) i
`);
await db.exec(`
  insert into betty_workforce.market_companies(market_company_id,company_name,company_sector_tag,company_country)
  select 'client-company-'||i,'Synthetic company '||i,
    'Sector '||lpad(((i-1)/5+1)::text,4,'0'),'TH'
  from generate_series(1,2250) i
`);
for (const [sector, count] of [
  ["client-private-three", 3],
  ["client-private-two", 2],
]) {
  await db.query(
    `
    insert into betty_workforce.market_companies(market_company_id,company_name,company_sector_tag,company_country)
    select $1||i,'Private company '||i,$1,'TH' from generate_series(1,$2::int) i
  `,
    [sector, count],
  );
}
await db.exec(`
  insert into betty_workforce.job_postings(job_posting_id,market_source_id,market_company_id,
    role_family,job_title_raw,job_status,synthetic_data_flag)
  select mc.market_company_id,'client-source-'||((row_number() over(order by mc.market_company_id)-1)%5+1),
    mc.market_company_id,'Client aggregate family','Synthetic aggregate role','active',false
  from betty_workforce.market_companies mc where mc.company_country='TH'
`);
await db.exec(`
  insert into betty_workforce.job_posting_skills(job_posting_id,skill_name_normalized)
  select jp.job_posting_id,'Client aggregate skill '||((row_number() over(order by jp.job_posting_id)-1)%5+1)
  from betty_workforce.job_postings jp join betty_workforce.market_sources ms using(market_source_id)
  where ms.source_country='TH'
`);
const clientSlices = ["postingKpis", "companySectorSplit", "sectorPulse"];
const clientRows = await read("agg_market_native");
check(clientRows.length < 2000, "Clients fixture retains global paging bound");
for (const slice of clientSlices) {
  const panel = data(clientRows, slice, "TH");
  check(
    panel.length > 0 && panel.length <= 13,
    `Clients ${slice} retains bounded panel`,
  );
}
const clientKpis = data(clientRows, "postingKpis", "TH")[0];
check(
  clientKpis.posting_count === 2255 && clientKpis.company_count === 2255,
  "Clients KPIs retain more than 2000 source postings and companies",
);
check(
  clientKpis.source_count === 5 && clientKpis.skill_count === 5,
  "Clients source and skill counts remain qualifying cells",
);
for (const [slice, metric] of [
  ["companySectorSplit", "company_count"],
  ["sectorPulse", "posting_count"],
]) {
  const panel = data(clientRows, slice, "TH");
  check(
    panel.reduce((sum, p) => sum + (p[metric] ?? 0), 0) === 2255,
    `Clients ${slice} top groups plus qualifying pool retain total`,
  );
  check(
    panel.some((p) => p._pooled && p[metric] >= 5),
    `Clients ${slice} retains qualifying Other pool`,
  );
  check(
    panel.every((p) => p[metric] === 0 || p[metric] >= 5),
    `Clients ${slice} never publishes small contributing cells`,
  );
}
check(
  !JSON.stringify(clientRows).includes("client-private-three") &&
    !JSON.stringify(clientRows).includes("client-private-two"),
  "Clients small sector labels remain absent after qualifying pooling",
);
await db.exec(
  `delete from betty_workforce.job_posting_skills where job_posting_id like 'client-private-two%'`,
);
await db.exec(
  `delete from betty_workforce.job_postings where job_posting_id like 'client-private-two%'`,
);
await db.exec(
  `delete from betty_workforce.market_companies where market_company_id like 'client-private-two%'`,
);
const hiddenClientRows = await read("agg_market_native");
check(
  hiddenClientRows.length < 2000,
  "Clients suppressed fixture retains global paging bound",
);
check(
  data(hiddenClientRows, "postingKpis", "TH")[0].posting_count === 2253,
  "Clients unsuppressed total remains measured after removal",
);
for (const [slice, metric] of [
  ["companySectorSplit", "company_count"],
  ["sectorPulse", "posting_count"],
]) {
  const panel = data(hiddenClientRows, slice, "TH");
  check(
    panel.length > 0 && panel.length <= 13,
    `Clients hidden ${slice} remains bounded`,
  );
  check(
    panel.some((p) => p[metric] >= 5 && !p._withheld_fields.includes(metric)),
    `Clients ${slice} keeps unrelated qualifying cells visible`,
  );
  check(
    panel.some(
      (p) =>
        p._pooled && p[metric] === null && p._withheld_fields.includes(metric),
    ),
    `Clients ${slice} marks the small pool and its bounded tail unavailable`,
  );
  check(
    panel.reduce((sum, p) => sum + (p[metric] ?? 0), 0) < 2250,
    `Clients ${slice} hides a complement so the remaining three cannot be subtracted`,
  );
}
check(
  !JSON.stringify(hiddenClientRows).includes("client-private-three"),
  "Clients remaining small sector label stays absent",
);
let clientMaxRecordBytes = 0;
for (const row of [...clientRows, ...hiddenClientRows]) {
  const imported = Object.fromEntries(
    Object.entries(row).map(([key, value], index) => [
      `00000000-0000-0000-0000-${String(index + 1).padStart(12, "0")}`,
      key === "payload" ? JSON.stringify(value) : value,
    ]),
  );
  clientMaxRecordBytes = Math.max(
    clientMaxRecordBytes,
    Buffer.byteLength(JSON.stringify(imported)),
  );
}
check(
  clientMaxRecordBytes < 90000,
  "Clients fixture import records fit the byte bound",
);
console.log(
  `Bounded Clients fixture: ${clientRows.length} records from 2255 companies and postings across 452 sectors, maximum imported record ${clientMaxRecordBytes} bytes`,
);
console.log(
  `Bounded Market fixture: ${boundedMarket.length} records from 2404 ranked source rows`,
);
console.log(`${checks} native Market/DDSS projection checks passed`);
await db.close();
