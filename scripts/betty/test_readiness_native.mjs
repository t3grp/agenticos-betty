// Synthetic PGlite fixture. No external database or source files are read.
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const { PGlite } = await import(
  pathToFileURL(process.env.PGLITE_MODULE_PATH).href
);
const db = new PGlite();
const query = process.env.READINESS_QUERY;
const counts = [
  "people_count",
  "mapped_supply",
  "specialist_supply",
  "market_demand",
  "learning_support",
  "low_signal_count",
  "validated_supply",
  "available_supply",
];
const scores = [
  "readiness_score",
  "ready_depth",
  "demand_gap",
  "confidence_score",
  "evidence_confidence_score",
  "evidence_freshness_days",
  "target_readiness_score",
  "readiness_gap",
  "build_capacity_score",
  "buy_market_supply_score",
  "borrow_partner_score",
  "rent_vendor_score",
  "intervention_feasibility",
  "previous_readiness_score",
  "classification_confidence",
  "sort_order",
];
const labels = [
  "skill_name",
  "capability_key",
  "specialisation_status",
  "proficiency_level",
  "readiness_scope",
  "classification_status",
  "classification_rule_version",
  "refreshed_at",
  "threshold_status",
  "trend_direction",
  "recommended_action",
];
await db.exec(`
create schema betty_workforce;
create table betty_workforce.dashboard_skills_readiness_rollup(country_code text,${[...counts, ...scores].map((k) => `${k} numeric`).join(",")},${labels.map((k) => `${k} text`).join(",")});
create table betty_workforce.dashboard_person_capability_rollup(country_code text,person_id text,capability_key text,capability_name text,management_level text,proficiency_weight numeric,roster_exited boolean,terminated_12m boolean);
create table betty_workforce.dashboard_learning_capability_rollup(country_code text,capability_category text,capability_key text,capability_confidence text,capability_review_status text,classification_status text,classification_rule_version text,rank_order int,refreshed_at text,enrolment_count int);
create table betty_workforce.learning_enrolments(person_id text,completion_date date,learning_hours numeric,completion_status text);
create table betty_workforce.people_current(person_id text,country_code text,worker_type text);
create table betty_workforce.people(person_id text,country_code text,worker_type text);
create table betty_workforce.skill_evidence_signals(person_id text,evidence_type text);
`);
let checks = 0;
function check(value, message) {
  assert.ok(value, message);
  checks++;
}
const read = async () => (await db.query(query)).rows;
const payloads = (rows, slice) =>
  rows
    .filter((r) => r.slice_key === slice && !r.scope_marker)
    .map((r) => r.payload);
const readiness = (rows) =>
  payloads(
    rows.filter((r) => r.country_code === "SG"),
    "dashboard_skills_readiness_rollup",
  );
async function add(name, n, overrides = {}) {
  const record = {
    country_code: "SG",
    skill_name: name,
    capability_key: name,
    specialisation_status: "Specialist",
    proficiency_level: "Advanced",
    readiness_scope: "included",
    classification_status: "classified",
    ...Object.fromEntries(counts.map((k) => [k, n])),
    ...Object.fromEntries(scores.map((k) => [k, 60])),
    ...overrides,
  };
  await db.query(
    `insert into betty_workforce.dashboard_skills_readiness_rollup(${Object.keys(record).join(",")}) values(${Object.keys(
      record,
    )
      .map((_, i) => `$${i + 1}`)
      .join(",")})`,
    Object.values(record),
  );
}
const empty = await read();
check(
  empty.some((r) => r.scope_marker),
  "Empty snapshots retain a scope marker",
);
await add("Large one", 30);
await add("Large two", 20);
await add("private-small", 3);
let rows = await read();
check(
  readiness(rows).some(
    (r) => r.skill_name === "Large one" && r.people_count === 30,
  ),
  "A small cell must not hide unrelated large cells",
);
check(
  !JSON.stringify(rows).includes("private-small"),
  "A wholly small row loses its label",
);
check(
  readiness(rows)
    .filter((r) => r.skill_name === "Other (<5 each)")
    .every((r) => r.people_count == null),
  "A small pool remains hidden",
);
await add("private-second", 3);
rows = await read();
check(
  readiness(rows)
    .filter((r) => r._pooled)
    .every((r) => r.mapped_supply == null),
  "Unavailable underlying pool memberships cannot become invented unique people",
);
check(
  readiness(rows).some(
    (r) => r.skill_name === "Large two" && r.people_count === 20,
  ),
  "A qualifying pool does not trigger secondary suppression",
);
await add("Mixed cells", 50, { market_demand: 2, readiness_score: 90 });
rows = await read();
const mixed = readiness(rows).find((r) => r.skill_name === "Mixed cells");
check(
  mixed?.people_count === 50,
  "A small demand cell does not hide the people count",
);
check(
  mixed?.market_demand === null && mixed?.readiness_score === null,
  "Scores cannot expose hidden operands",
);
await add("Not measured", 50, { readiness_score: null, readiness_gap: null });
rows = await read();
check(
  readiness(rows).find((r) => r.skill_name === "Not measured")
    ?.readiness_score === null,
  "Unmeasured readiness remains null",
);
await add("Split proficiency", 10, {
  people_count: 3,
  proficiency_level: "Advanced",
});
await add("Split proficiency", 10, {
  people_count: 7,
  proficiency_level: "Beginner",
});
rows = await read();
check(
  readiness(rows)
    .filter((r) => r.skill_name === "Split proficiency")
    .every((r) => r.people_count === null),
  "A repeated capability total cannot reveal a hidden proficiency count",
);
await add("Split status", 10, {
  people_count: 3,
  specialisation_status: "Generalist",
});
await add("Split status", 10, {
  people_count: 7,
  specialisation_status: "Specialist",
});
rows = await read();
check(
  readiness(rows)
    .filter((r) => r.skill_name === "Split status")
    .every((r) => r.people_count === null),
  "A repeated capability total cannot reveal a hidden status count",
);
await add("Three bands", 30, {
  people_count: 3,
  proficiency_level: "Advanced",
  ready_depth: 19.5,
});
await add("Three bands", 30, {
  people_count: 7,
  proficiency_level: "Beginner",
  ready_depth: 19.5,
});
await add("Three bands", 30, {
  people_count: 20,
  proficiency_level: "Expert",
  ready_depth: 19.5,
});
rows = await read();
check(
  readiness(rows).some(
    (r) => r.skill_name === "Three bands" && r.people_count === 20,
  ),
  "The large proficiency cell remains visible",
);
check(
  readiness(rows)
    .filter((r) => r.skill_name === "Three bands")
    .every((r) => r.ready_depth === null && r.readiness_score === null),
  "Repeated weighted depth and scores cannot recover hidden proficiency bands",
);
await add("Foreign", 50, { country_code: "TH" });
rows = await read();
check(
  !JSON.stringify(rows.filter((r) => r.country_code === "SG")).includes(
    '"Foreign"',
  ),
  "Country slices must not include another country's aggregate",
);
check(
  rows.some(
    (r) => r.country_code === "TH" && r.payload.skill_name === "Foreign",
  ),
  "An available source country gets its own scoped aggregate",
);
await db.exec(`
insert into betty_workforce.dashboard_person_capability_rollup
select 'SG','private-person-'||i,'engineering','Engineering',case when i<=20 then 'Consultant' else 'Analyst' end,1,false,false from generate_series(1,23) i;
insert into betty_workforce.people_current select 'private-person-'||i,'SG','employee' from generate_series(1,23) i;
insert into betty_workforce.learning_enrolments select 'private-person-'||i,date '2026-11-01',2,'Completed' from generate_series(1,20) i;
insert into betty_workforce.learning_enrolments select 'private-person-'||i,date '2026-11-02',2,'Completed' from generate_series(21,23) i;
insert into betty_workforce.learning_enrolments values('private-person-1',date '2026-11-03',2,'Not completed');
insert into betty_workforce.dashboard_learning_capability_rollup(country_code,capability_category,capability_key,enrolment_count) values('SG','Engineering','engineering',30),('SG','private-category','small',3),('SG','Advisory','advisory',20);
`);
rows = await read();
check(
  payloads(rows, "agg_skill_breadth").some((r) => r.people === 23),
  "Breadth counts unique people",
);
check(
  !JSON.stringify(rows).includes("private-person-"),
  "No person identifier escapes",
);
check(
  !payloads(rows, "agg_learning_completion_daily").some(
    (r) => r.completion_day === "2026-11-03",
  ),
  "Incomplete courses do not count",
);
await db.exec(`delete from betty_workforce.learning_enrolments;
insert into betty_workforce.learning_enrolments select 'private-person-'||i,date '2026-11-01',2,'Completed' from generate_series(1,3) i;
insert into betty_workforce.learning_enrolments select 'private-person-'||i,date '2026-11-02',2,'Completed' from generate_series(1,3) i;`);
rows = await read();
const pooledDays = payloads(rows, "agg_learning_completion_daily").find(
  (r) => r._pooled,
);
check(pooledDays?.completions === 6, "Pooled completions count events");
check(
  pooledDays?.distinct_learners === null,
  "Three repeat learners stay hidden across pooled days",
);
await db.exec(`insert into betty_workforce.dashboard_person_capability_rollup
select 'SG','overlap-'||i,c,c,'Analyst',1,true,true from generate_series(1,3) i cross join (values('a'),('b'),('c')) caps(c);
insert into betty_workforce.people select 'overlap-'||i,'SG','employee' from generate_series(1,3) i;
insert into betty_workforce.skill_evidence_signals select 'overlap-'||i,e from generate_series(1,3) i cross join (values('assessed'),('self-reported')) kinds(e);`);
rows = await read();
for (const slice of [
  "agg_skills_at_risk",
  "agg_capability_adjacency",
  "agg_evidence_source_mix",
]) {
  const pools = payloads(rows, slice).filter((r) => r._pooled);
  check(pools.length > 0, `Pool fixture exercises ${slice}`);
  check(
    pools.every((r) => (r.people ?? r.at_risk_people) == null),
    `Three repeated people do not become a qualifying pool in ${slice}`,
  );
}
for (const r of rows) {
  check(
    ["SG", "TH", "MY", "ID"].includes(r.country_code) &&
      r.sector_scope === "all",
    "Source scope is explicit",
  );
  check(
    JSON.stringify(r).length < 100000,
    "Each serialized payload is below 100k characters",
  );
  check(r.payload !== null, "Suppression preserves a valid object");
  for (const [key, value] of Object.entries(r.payload)) {
    if (
      [
        ...counts,
        "people",
        "enrolment_count",
        "completions",
        "distinct_learners",
        "total_completions",
        "total_distinct_learners",
        "at_risk_people",
        "roster_exited",
        "terminated_12m",
      ].includes(key)
    )
      check(value === null || value >= 5, `Unsafe cell ${key}`);
  }
}
await add('"'.repeat(40000), 50);
await assert.rejects(read, /Readiness record exceeds safe size/);
checks++;
console.log(`${checks} synthetic readiness checks passed`);
await db.close();
