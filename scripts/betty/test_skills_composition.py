#!/usr/bin/env python3
"""Check the M3 skills manifest (/readiness, /skills-gap, /reskilling) on fixture rows.

    PGLITE_MODULE_PATH=/path/to/@electric-sql/pglite/dist/index.js python3 scripts/betty/test_skills_composition.py

Reads only the repo: the bindings, the fixture and dashboard_tables.yaml. No source database, no live import.
The source column list is copied from betty-next/lib/betty/orm/schema (dashboardSkillsReadinessRollup) at
t3grp/Betty a62994725d609342a580dde06ed108c5a2e61f61.
"""

import json
import os
import subprocess
import sys
import types
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
APPS = HERE.parent / "betty_apps"
sys.path.insert(0, str(HERE))
try:
    import psycopg2  # noqa: F401
except ModuleNotFoundError:
    sys.modules["psycopg2"] = types.SimpleNamespace(Error=Exception)
from import_dashboard_tables import cell, column_type, external_id, record_size

TABLE = "dashboard_skills_readiness_rollup"
# Source columns of dashboard_skills_readiness_rollup at a62994725 (snake_case of the Drizzle columns).
SOURCE_COLUMNS = {
    "country_code",
    "skill_name",
    "specialisation_status",
    "proficiency_level",
    "readiness_scope",
    "people_count",
    "sort_order",
    "refreshed_at",
    "capability_key",
    "classification_status",
    "classification_confidence",
    "classification_rule_version",
    "classification_rationale",
    "source_signal",
    "readiness_score",
    "ready_depth",
    "mapped_supply",
    "specialist_supply",
    "market_demand",
    "demand_gap",
    "learning_support",
    "recommended_action",
    "confidence_score",
    "low_signal_count",
    "evidence_confidence_score",
    "evidence_freshness_days",
    "validated_supply",
    "available_supply",
    "target_readiness_score",
    "readiness_gap",
    "threshold_status",
    "build_capacity_score",
    "buy_market_supply_score",
    "borrow_partner_score",
    "rent_vendor_score",
    "intervention_feasibility",
    "trend_direction",
    "previous_readiness_score",
}
NULLABLE = {
    "readiness_score",
    "readiness_gap",
    "previous_readiness_score",
    "evidence_freshness_days",
    "country_code",
}
NUMERIC = {"ready_depth", "demand_gap", "available_supply"}
PGLITE_TYPE = {
    "country_code": "text",
    "skill_name": "text",
    "refreshed_at": "text",
    "sort_order": "integer",
}

bindings = json.loads((APPS / "skills_app_bindings.json").read_text(encoding="utf-8"))["bindings"]
fixture = json.loads((APPS / "fixtures" / "skills_composition.json").read_text(encoding="utf-8"))
rows = fixture["rows"]
tables = yaml.safe_load((HERE / "dashboard_tables.yaml").read_text(encoding="utf-8"))["tables"]

# 1. Manifest shape and source parity.
assert len(bindings) <= 5, "more than five bindings"
binding = bindings["skills_readiness"]
assert binding["table"] == "Betty · " + TABLE, "binding does not read the rollup table"
assert binding["limit"] <= 1000, "binding limit above the importer row cap"
assert "filters" not in binding, "a filter would drop the all-scope rows (country_code NULL)"
assert binding["sort"] == {"by": "sort_order", "direction": "asc"}
assert any(t["name"] == TABLE and t.get("mode") == "replace" for t in tables), (
    "table not in dashboard_tables.yaml"
)
labels = set(binding["fields"])
assert labels == set(binding["fields"].values()), (
    "identity mapping expected: page label = source column"
)
assert labels <= SOURCE_COLUMNS, f"unknown source columns: {sorted(labels - SOURCE_COLUMNS)}"
assert binding["sort"]["by"] in labels, "sort column not bound"

# 2. Fixture: exact field set, two scopes, real zero and not-measured null both present.
for row in rows:
    assert set(row) == labels, f"fixture row keys differ from binding: {sorted(set(row) ^ labels)}"
scopes = {row["country_code"] for row in rows}
assert "SG" in scopes and None in scopes, (
    "fixture needs the SG scope and the all scope (NULL country)"
)
assert any(row["readiness_score"] == 0 for row in rows), "fixture needs a measured real zero"
assert any(row["readiness_score"] is None for row in rows), "fixture needs a not-measured NULL"
assert [row["sort_order"] for row in rows] == sorted(row["sort_order"] for row in rows)

# 3. Importer conversion and size, as the importer would send each row.
seen: dict[str, int] = {}
converted = []
for row in rows:
    values = {}
    for name, value in row.items():
        pg = (
            "timestamptz"
            if name == "refreshed_at"
            else "numeric"
            if name in NUMERIC
            else "integer"
            if isinstance(value, int) and not isinstance(value, bool)
            else "text"
        )
        if isinstance(value, float) and name not in NUMERIC:
            pg = "numeric"
        values[name] = cell(value, column_type(pg, None))
    converted.append(values)
    external_id(row, [], seen)
assert len({json.dumps(r, sort_keys=True) for r in rows}) == len(rows), (
    "fixture rows must be distinct"
)
sizes = [record_size(v) for v in converted]
assert len(rows) <= binding["limit"] and max(sizes) < 1_000_000, "row or record limit exceeded"

# 4. PGlite: run the binding projection over source-shaped rows, compare to the fixture.
PGLITE = os.environ.get("PGLITE_MODULE_PATH")
if not PGLITE:
    raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
module = Path(PGLITE).expanduser().resolve()
if not module.is_file():
    raise SystemExit(f"PGlite module not found: {module}")

cols = list(binding["fields"])
ddl = ", ".join(
    f"{c} {PGLITE_TYPE.get(c, 'double precision' if c in NUMERIC else 'integer' if c in ('people_count', 'readiness_score', 'mapped_supply', 'specialist_supply', 'market_demand', 'learning_support', 'confidence_score', 'low_signal_count', 'evidence_freshness_days', 'validated_supply', 'target_readiness_score', 'readiness_gap', 'build_capacity_score', 'buy_market_supply_score', 'borrow_partner_score', 'rent_vendor_score', 'previous_readiness_score') else 'text')}"
    for c in cols
)
inserts = []
for row in rows:
    vals = []
    for c in cols:
        v = row[c]
        vals.append(
            "null"
            if v is None
            else ("'" + v.replace("'", "''") + "'" if isinstance(v, str) else str(v))
        )
    # PGlite harness: table and column names come from the reviewed binding config, and string values
    # are quoted with their quotes doubled, so no untrusted input reaches this SQL.
    inserts.append(
        f"insert into betty_workforce.{TABLE} ({', '.join(cols)}) values ({', '.join(vals)});"  # noqa: S608
    )
setup_sql = (
    "create schema betty_workforce;"
    f" create table betty_workforce.{TABLE} ({ddl});" + " ".join(inserts)
)
projection = f"select {', '.join(cols)} from betty_workforce.{TABLE} order by sort_order asc limit {binding['limit']}"  # noqa: S608

runner = r"""
import { PGlite } from 'PGLITE_URL';
const db = new PGlite();
await db.exec(process.env.SETUP_SQL);
const res = await db.query(process.env.PROJECTION_SQL);
process.stdout.write(JSON.stringify(res.rows));
await db.close();
""".replace("PGLITE_URL", module.as_uri())
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={**os.environ, "SETUP_SQL": setup_sql, "PROJECTION_SQL": projection},
    text=True,
    capture_output=True,
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout.strip().splitlines()[-1])
assert len(got) == len(rows), "projection row count differs from fixture"
for g, want in zip(got, rows):
    for c in cols:
        gv, wv = g[c], want[c]
        if c in NUMERIC and gv is not None:
            gv = float(gv)
        if c == "refreshed_at":
            gv = str(gv)
        assert gv == wv or (gv is None and wv is None), (
            f"projection differs at {c}: {gv!r} != {wv!r}"
        )

print(
    f"skills manifest checks passed: {len(rows)} rows, {len(cols)} fields, scopes {sorted(str(s) for s in scopes)}, "
    f"max record {max(sizes)} bytes"
)
