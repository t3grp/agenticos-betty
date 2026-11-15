"""Verify binding 5 on synthetic PGlite sources; no live import."""

import json
import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
entries = yaml.safe_load(
    (ROOT / "scripts/betty/dashboard_tables.yaml").read_text(encoding="utf-8")
)["tables"]
entry = next(e for e in entries if e["name"] == "agg_sg_planning")
query = entry["query"]
seed = (ROOT / "scripts/betty_apps/fixtures/betty_sg_planning_sources.sql").read_text()
module = Path(os.environ["PGLITE_MODULE_PATH"]).resolve().as_uri()
runner = r"""
import { PGlite } from 'PGLITE_URL';
const db = new PGlite();
const query = process.env.PROJECTION_SQL;
await db.exec(process.env.SETUP_SQL);
const read = async () => (await db.query(query)).rows;
const initial = await read();
await db.exec(`begin;
insert into betty_workforce.demand_roles select 'TH','FOREIGN',100 from generate_series(1,20);
insert into betty_workforce.demand_roles select 'Thailand','FOREIGN',100 from generate_series(1,20);
insert into betty_workforce.people_current values ('FOREIGN','TH','employee','FOREIGN'),('FOREIGN2','Thailand','employee','FOREIGN');
insert into betty_workforce.world_tomorrow_requirement_sets values (2,'TH','FOREIGN','FOREIGN'),(3,'Thailand','FOREIGN','FOREIGN');
insert into betty_workforce.world_tomorrow_skill_requirements values (2,'FOREIGN'),(3,'FOREIGN');
insert into betty_workforce.action_planning_scenarios values ('TH','FOREIGN'),('Thailand','FOREIGN');
insert into betty_workforce.fy27_business_line_strategy values ('TH','FOREIGN'),('Thailand','FOREIGN');`);
const foreign = await read();
await db.exec('rollback');
await db.exec(`insert into betty_workforce.demand_roles select 'SG','Synthetic tiny',1 from generate_series(1,3);`);
const folded = await read();
await db.exec(`update betty_workforce.demand_roles set priority = repeat('"\\界', 200000) where priority = 'Synthetic large';`);
let byteError=''; try { await read(); } catch(e) { byteError=e.message; }
await db.exec(`truncate betty_workforce.demand_roles;`);
// 8 packed rows x 126 = 1008, above the 1000-row cap.
let rowError=''; try { await db.query(query.replace('from packed p', 'from packed p cross join generate_series(1,126)')); } catch(e) { rowError=e.message; }
await db.exec(`truncate betty_workforce.people_current,
betty_workforce.world_tomorrow_requirement_sets, betty_workforce.world_tomorrow_skill_requirements,
betty_workforce.action_planning_scenarios, betty_workforce.fy27_business_line_strategy;`);
const empty = await read();
process.stdout.write(JSON.stringify({initial,foreign,folded,empty,rowError,byteError}));
await db.close();
""".replace("PGLITE_URL", module)
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={**os.environ, "PROJECTION_SQL": query, "SETUP_SQL": seed},
    capture_output=True,
    text=True,
    encoding="utf-8",
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout)
checks = 0


def check(value: bool) -> None:
    global checks
    assert value
    checks += 1


def payload(rows: list[dict], key: str) -> list[dict]:
    return next(r["payload"] for r in rows if r["slice_key"] == key)


def keys_in(value: object) -> set[str]:
    """Every object key at any depth of a JSON value."""
    found: set[str] = set()
    if isinstance(value, dict):
        found |= set(value)
        for item in value.values():
            found |= keys_in(item)
    elif isinstance(value, list):
        for item in value:
            found |= keys_in(item)
    return found


EXPECTED_SLICES = {
    ("talent_planning", "requirements"),
    ("talent_planning", "scenarios"),
    ("growth_themes", "strategy"),
    ("action_planning", "career_pyramid"),
    ("action_planning", "role_watchlist"),
    ("action_planning", "role_total"),
    ("scenario", "unavailable"),
    ("future_skills", "unavailable"),
}
check(entry["key"] == ["view_id", "slice_key"])
check(len(got["initial"]) == 8)
check({(r["view_id"], r["slice_key"]) for r in got["initial"]} == EXPECTED_SLICES)
# Self-test: the helper must find nested keys, or the learner-key check below proves nothing.
check(keys_in([{"outer": {"mean_hours": 1}}]) == {"outer", "mean_hours"})
check(
    all(
        set(r) == {"view_id", "slice_key", "country_code", "payload"}
        and r["country_code"] == "SG"
        for r in got["initial"]
    )
)
check(got["initial"] == got["foreign"])
career = {r["management_level"]: r for r in payload(got["initial"], "career_pyramid")}
check(career["Synthetic small"]["people"] is None)
check(career["Synthetic large"]["people"] == 5)
check(career["Synthetic mixed"]["people"] == 9)
check(career["Synthetic wide"]["people"] == 10)
# Five employees; the three contractors in this group are excluded from career people.
check(career["Synthetic over"]["people"] == 5)
check(
    all(
        not (keys_in(row["payload"]) & {"learners", "mean_hours"})
        for row in got["initial"]
    )
)
roles = {r["priority"]: r for r in payload(got["initial"], "role_watchlist")}
check(roles["Synthetic large"]["roles"] == 10)
check(roles["Synthetic medium"]["roles"] is None)
check(roles["Other (<5 each)"]["roles"] is None)
check(roles["Synthetic medium"]["mean_aging_days"] is None)
folded = payload(got["folded"], "role_watchlist")
check(next(r["roles"] for r in folded if r["priority"] == "Other (<5 each)") == 7)
check(
    sum(r["roles"] for r in folded) == payload(got["folded"], "role_total")[0]["roles"]
)
check(all(r["payload"] == [] for r in got["empty"]))
check("over 1000 packed rows" in got["rowError"])
check("over 1000000 record bytes" in got["byteError"])
check(
    all(
        x not in json.dumps(got["initial"])
        for x in (
            "person_id",
            "private-person",
            "private-mixed",
            "private-wide",
            "private-over",
            "owner_name",
            "email",
            "scenario_name",
        )
    )
)
check(
    all(
        x not in query
        for x in (
            "scenario_lever_targets",
            "planning_baselines",
            "country_section_",
            "future_skills_account",
            "future_skills_skill",
            "sea-fy27-skills",
        )
    )
)
check("limit " not in query.lower())
print(f"{checks} checks passed")
