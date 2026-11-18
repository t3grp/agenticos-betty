// Synthetic source facts only. No live data, no bundled workbook and no source credentials are read.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
const queries = JSON.parse(process.env.NATIVE_QUERIES);
const db = new PGlite();

await db.exec(`create schema betty_workforce;
create table betty_workforce.people_current(person_id text,country_code text,worker_type text,management_level text,career_level text);
create table betty_workforce.market_sources(market_source_id text,source_country text,source_type text);
create table betty_workforce.job_postings(job_posting_id text,market_source_id text);
create table betty_workforce.source_files(source_file_id text,source_family text,snapshot_date date,ingested_at timestamptz,raw_row_count int);
create table betty_workforce.data_quality_checks(data_quality_check_id text,severity text);
create table betty_workforce.data_quality_findings(data_quality_finding_id text,source_file_id text,target_table text,data_quality_check_id text);
create table betty_workforce.insight_cards(insight_card_id text,country_scope text,severity_score numeric,approved_for_executive boolean,headline text);
create table betty_workforce.insight_provenance_links(insight_provenance_link_id text,insight_card_id text,link_order int,evidence_type text,validation_status text,source_file_id text,why_path text,source_table text,transformation_name text);
create table betty_workforce.world_tomorrow_requirement_sets(requirement_set_id text,country_scope text,time_horizon text,source_type text);
create table betty_workforce.world_tomorrow_skill_requirements(skill_requirement_id text,requirement_set_id text,skill_name text,priority_level text);`);

// People: SG 6 employees (5 Manager, 1 Analyst), TH 4 Analyst, MY 7 Consultant, ID none; contingent rows ignored.
const people = [];
for (let i = 0; i < 5; i++) people.push([`sg${i}`, "SG", "employee", "Manager", null]);
people.push(["sg5", "SG", "employee", "Analyst", null]);
for (let i = 0; i < 4; i++) people.push([`th${i}`, "TH", "employee", "Analyst", null]);
for (let i = 0; i < 7; i++) people.push([`my${i}`, "MY", "employee", "Consultant", null]);
people.push(["c1", "SG", "contingent", "Manager", null]);
for (const row of people) {
  await db.query("insert into betty_workforce.people_current values ($1,$2,$3,$4,$5)", row);
}

// Postings: SG 5 visible; TH 3 visible-source plus a synthetic seed source that must be excluded; MY none.
await db.exec(`insert into betty_workforce.market_sources values
 ('ms_sg','SG','listing'),('ms_th','TH','listing'),('ms_seed','TH','synthetic seed');`);
for (let i = 0; i < 5; i++) await db.query("insert into betty_workforce.job_postings values ($1,'ms_sg')", [`jp_sg${i}`]);
for (let i = 0; i < 3; i++) await db.query("insert into betty_workforce.job_postings values ($1,'ms_th')", [`jp_th${i}`]);
for (let i = 0; i < 10; i++) await db.query("insert into betty_workforce.job_postings values ($1,'ms_seed')", [`jp_seed${i}`]);

// Source files: atp_hc_fact (1 file, dated), market_sources (6 files, one undated), skills (1 undated file).
await db.exec(`insert into betty_workforce.source_files values
 ('sf1','atp_hc_fact','2026-11-01','2026-11-02 09:00:00+00',120),
 ('sf_skill','skills',null,'2026-10-01 08:00:00+00',40);`);
for (let i = 0; i < 6; i++) {
  await db.query("insert into betty_workforce.source_files values ($1,'market_sources',$2,$3,$4)", [
    `ms_file${i}`,
    i === 5 ? null : "2026-10-15",
    "2026-10-20 10:00:00+00",
    100,
  ]);
}
// One source file with no family, old and undated, so it never moves the latest dates.
await db.exec(`insert into betty_workforce.source_files values ('sf_nofamily',null,null,'2025-01-01 00:00:00+00',3);`);

// Quality: six error checks, two warning checks, one check with no severity.
for (let i = 0; i < 6; i++) await db.query("insert into betty_workforce.data_quality_checks values ($1,'error')", [`dqc_e${i}`]);
await db.exec(`insert into betty_workforce.data_quality_checks values ('dqc_w1','warning'),('dqc_w2','warning'),('dqc_n',null);`);
// Findings: seven on atp_hc_fact (six via error checks), two warning findings on skills.
for (let i = 0; i < 6; i++) {
  await db.query("insert into betty_workforce.data_quality_findings values ($1,'sf1',null,$2)", [`f_atp${i}`, `dqc_e${i}`]);
}
await db.exec(`insert into betty_workforce.data_quality_findings values ('f_atp_w','sf1',null,'dqc_w1'),
 ('f_sk1','sf_skill',null,'dqc_w2'),('f_sk2','sf_skill',null,'dqc_w2');`);
// One finding with neither a source file nor a target table.
await db.exec(`insert into betty_workforce.data_quality_findings values ('f_orphan',null,null,'dqc_w1');`);

// Insight cards: SG-scope c1..c6, SEA-scope c7..c8, one unapproved card.
await db.exec(`insert into betty_workforce.insight_cards values
 ('c1','SG',3.1,true,'h1'),('c2','SG',2.2,true,'h2'),('c3','SG',1.4,true,'h3'),('c4','SG',4.0,true,'h4'),
 ('c5','SG',null,true,'h5'),('c6','SG',null,true,'h6'),('c7','SEA',2.0,true,'h7'),('c8','SEA',2.5,true,'h8'),
 ('c9','SG',5.0,false,'h9');`);
await db.exec(`insert into betty_workforce.insight_provenance_links values
 ('l1','c1',1,'source_row','validated','sf1','why','t','x'),
 ('l2','c2',1,'source_row','validated','sf1','why','t','x'),
 ('l3','c3',1,'source_row','validated','sf1','why','t','x'),
 ('l4','c4',1,'source_row','validated','sf1','why','t','x'),
 ('l5','c5',1,'source_row','pending','missing_file','why','t','x'),
 ('l8','c8',1,'source_row','validated','sf1','why','t','x');`);

// Requirements: r1 SG (six skill rows: five High, one Low, FY27); r2 SEA (two High, FY28).
await db.exec(`insert into betty_workforce.world_tomorrow_requirement_sets values
 ('r1','SG','FY27','s'),('r2','SEA','FY28','s');`);
for (let i = 0; i < 5; i++) await db.query("insert into betty_workforce.world_tomorrow_skill_requirements values ($1,'r1','skill',$2)", [`sr1_${i}`, "High"]);
await db.exec(`insert into betty_workforce.world_tomorrow_skill_requirements values
 ('sr1_low','r1','skill','Low'),('sr2_0','r2','skill','High'),('sr2_1','r2','skill','High');`);

const runQuery = (name) => db.query(queries[name]).then((result) => result.rows);
const synthesis = await runQuery("agg_synthesis_native");
const internal = await runQuery("agg_internal_native");

// SG minus SEA: the SG view must not move when SEA-scope cards and requirements change.
// If SEA rows fed SG, a reader could subtract a published SEA figure from SG and recover a count under five.
await db.exec(`insert into betty_workforce.insight_cards values ('c10','SEA',1.0,true,'h10'),('c11','SEA',1.5,true,'h11'),('c12','SEA',2.0,true,'h12');
 insert into betty_workforce.world_tomorrow_requirement_sets values ('r3','SEA','FY27','s');
 insert into betty_workforce.world_tomorrow_skill_requirements values ('sr3_0','r3','skill','High'),('sr3_1','r3','skill','Low');`);
const internalMoreSea = await runQuery("agg_internal_native");
await db.exec(`delete from betty_workforce.world_tomorrow_skill_requirements where requirement_set_id='r3';
 delete from betty_workforce.world_tomorrow_requirement_sets where requirement_set_id='r3';
 delete from betty_workforce.insight_cards where insight_card_id in ('c10','c11','c12');`);

let checks = 0;
const check = (value, message) => {
  assert.ok(value, message);
  checks++;
};
const find = (rows, country, slice, rowKey) => {
  const hit = rows.filter((r) => r.country_code === country && r.slice_key === slice && r.row_key === rowKey);
  assert.equal(hit.length, 1, `expected one ${country} ${slice} ${rowKey} row, found ${hit.length}`);
  return hit[0];
};
const visible = (row) => row.payload.count !== null;
const hiddenRow = (row) => row.withheld === true && row.payload.count === null && row.payload._withheld_fields.includes("count");

// Universal rule: every published count is at least five; hidden counts carry no value.
for (const [label, rows] of [["synthesis", synthesis], ["internal", internal]]) {
  for (const row of rows) {
    if (row.scope_marker) continue;
    if (row.payload.count !== undefined && row.payload.count !== null) {
      check(row.payload.count >= 5, `${label} ${row.slice_key}/${row.row_key} shows a count under five`);
      check(row.withheld === false, `${label} ${row.slice_key}/${row.row_key} shows a count but is marked withheld`);
    }
    if (row.withheld) check(hiddenRow(row), `${label} ${row.slice_key}/${row.row_key} withheld without a null count`);
  }
}

// Scope markers keep each scope visible even when every value is withheld.
for (const country of ["SG", "TH", "MY", "ID"]) {
  check(synthesis.some((r) => r.country_code === country && r.scope_marker), `synthesis scope marker missing for ${country}`);
}
check(internal.some((r) => r.country_code === "SG" && r.scope_marker), "internal scope marker missing for SG");

// Internal holds the SG scope only: an SEA scope beside SG would let SG minus SEA give back a small count.
const sgView = (rows) => JSON.stringify(rows.filter((r) => r.country_code === "SG").map((r) => [r.slice_key, r.row_key, r.payload]).sort());
check(sgView(internal) === sgView(internalMoreSea), "SG internal rows change when SEA-scope data changes, so SG minus SEA can expose a small count");
check(internal.every((r) => r.country_code === "SG"), "internal output holds a row outside the SG scope");
check(!internal.some((r) => r.country_code === "SEA"), "internal output holds an SEA row");

// Every row has a key, and keys stay unique when the family is missing.
for (const [label, rows] of [["synthesis", synthesis], ["internal", internal]]) {
  check(rows.every((r) => r.row_key !== null && r.row_key !== undefined), `${label} holds a row with a null row_key`);
  const keys = rows.map((r) => [r.country_code, r.sector_scope, r.slice_key, r.row_key].join("|"));
  check(new Set(keys).size === keys.length, `${label} holds a duplicate key`);
}
check(hiddenRow(find(synthesis, "SG", "dataStatus", "unspecified/files")), "a source file with no family is counted as unspecified and withheld");
check(hiddenRow(find(synthesis, "SG", "dataStatus", "unspecified/findings")), "a finding with no family or target is counted as unspecified and withheld");
check(hiddenRow(find(internal, "SG", "quality", "unspecified/files")), "internal counts a file with no family as unspecified");
check(find(internal, "SG", "freshness", "unspecified/latest").payload.latest_snapshot_date === null, "the unspecified family has no snapshot date");

// Synthesis: headcount primary suppression, zero withheld, contingent rows excluded.
// SG total 6 = Manager 5 + Analyst 1. The Analyst cell is hidden, so the total is hidden too: 6 - 5 would give it back.
check(hiddenRow(find(synthesis, "SG", "headcount", "employees")), "SG headcount of six is withheld beside a withheld level cell");
check(find(synthesis, "TH", "headcount", "employees").payload.count === null, "TH headcount of four is withheld");
check(find(synthesis, "MY", "headcount", "employees").payload.count === 7, "MY headcount of seven is visible");
check(find(synthesis, "ID", "headcount", "employees").payload.count === null, "ID zero headcount is withheld");
check(find(synthesis, "MY", "headcount", "employees").payload.label === "Included workforce", "headcount label is preserved");

// Synthesis: headcount mix. Analyst(1) is small, so the visible Manager(5) is also withheld as the secondary cell.
check(hiddenRow(find(synthesis, "SG", "headcountMix", "Analyst")), "SG Analyst cell under five is withheld");
check(hiddenRow(find(synthesis, "SG", "headcountMix", "Manager")), "SG Manager cell is secondary-suppressed beside a small cell");
check(find(synthesis, "MY", "headcountMix", "Consultant").payload.count === 7, "MY single-level mix of seven is visible and equals visible headcount");

// Synthesis: market demand excludes synthetic seed sources and keeps the five-posting SG cell.
check(find(synthesis, "SG", "marketDemand", "postings").payload.count === 5, "SG postings of five are visible");
check(find(synthesis, "TH", "marketDemand", "postings").payload.count === null, "TH postings of three exclude the seed source and are withheld");

// Synthesis: governance and data status. Small companions suppress the larger sibling in the same group.
check(hiddenRow(find(synthesis, "SG", "governance", "error")), "governance error checks are secondary-suppressed beside small severities");
const atpFiles = find(synthesis, "SG", "dataStatus", "atp_hc_fact/files");
const atpFindings = find(synthesis, "SG", "dataStatus", "atp_hc_fact/findings");
const atpCritical = find(synthesis, "SG", "dataStatus", "atp_hc_fact/critical");
check(hiddenRow(atpFiles), "atp_hc_fact file count of one is withheld");
check(atpFindings.payload.count === 7, "atp_hc_fact findings of seven stay visible");
check(atpCritical.payload.count === 6, "atp_hc_fact critical findings of six stay visible in their own findings group");
check(find(synthesis, "SG", "dataStatus", "atp_hc_fact/files").payload._withheld_fields.includes("count"), "atp_hc_fact file count is withheld with no field leak");

// Synthesis: evidence pair suppression. A small no-link cell withholds the with-link cell too.
check(hiddenRow(find(synthesis, "SG", "evidence", "withLink")), "SG cards with a link are withheld with the small no-link cell");
check(hiddenRow(find(synthesis, "SG", "evidence", "noLink")), "SG cards without a link under five are withheld");

// Synthesis: freshness is dated and carries no counts.
const freshness = find(synthesis, "SG", "freshness", "latest");
check(freshness.payload.latest_snapshot_date === "2026-11-01", "latest snapshot date is preserved");
check(freshness.payload.latest_ingested_at === "2026-11-02T09:00:00Z", "latest ingested time is UTC ISO text");
check(freshness.withheld === false, "freshness is not withheld");

// Internal: cards, coverage and links.
// SG-scope cards only: six approved (four scored, two not measured). Both parts are small, so the total is secondary-suppressed.
check(hiddenRow(find(internal, "SG", "cards", "approved")), "SG approved cards (six, SG-scope only) are withheld beside two small parts");
check(hiddenRow(find(internal, "SG", "cards", "scored")), "SG scored cards are secondary-suppressed beside a small not-measured cell");
check(hiddenRow(find(internal, "SG", "cards", "notMeasured")), "SG not-measured cards under five are withheld");
check(hiddenRow(find(internal, "SG", "coverage", "withLink")), "SG with-link cards are withheld as a pair");
check(hiddenRow(find(internal, "SG", "coverage", "noLink")), "SG no-link cards under five are withheld");
check(hiddenRow(find(internal, "SG", "links", "validation/validated")), "validated links are secondary-suppressed beside a pending cell");
check(hiddenRow(find(internal, "SG", "links", "source/unresolved")), "unresolved source links under five are withheld");
check(hiddenRow(find(internal, "SG", "links", "source/resolved")), "resolved source links are secondary-suppressed beside the unresolved cell");

// Internal: SG requirements hold SG-scope sets only, aggregated by priority and horizon.
check(hiddenRow(find(internal, "SG", "requirements", "priority/High")), "SG High requirements are secondary-suppressed beside a Low cell");
check(hiddenRow(find(internal, "SG", "requirements", "priority/Low")), "SG Low requirements under five are withheld");

// Internal: quality and freshness per family.
check(hiddenRow(find(internal, "SG", "quality", "atp_hc_fact/files")), "internal atp_hc_fact file count of one is withheld");
check(find(internal, "SG", "quality", "market_sources/files").payload.count === 6, "internal market_sources file count of six is visible");
const marketDate = find(internal, "SG", "freshness", "market_sources/latest");
check(marketDate.payload.latest_snapshot_date === "2026-10-15", "market_sources latest snapshot date is preserved");
check(hiddenRow(find(internal, "SG", "freshness", "market_sources/withoutDate")), "undated market_sources count of one is withheld");

// No query may end with a semicolon or contain more than one statement.
for (const [name, sql] of Object.entries(queries)) {
  check(!sql.includes(";"), `${name} contains a semicolon`);
}

console.log(`native aggregate checks passed: ${checks}`);
console.log(`synthesis records: ${synthesis.length}, internal records: ${internal.length}`);
