"""Exercise the slice 4c SELECTs (agg_synthesis_native, agg_internal_native) against synthetic PostgreSQL facts only."""

import json
import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
NAMES = ("agg_synthesis_native", "agg_internal_native")
PGLITE = os.environ.get("PGLITE_MODULE_PATH")
if not PGLITE:
    raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
entries = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())["tables"]
queries = {item["name"]: item["query"] for item in entries if item["name"] in NAMES}
assert set(queries) == set(NAMES), sorted(queries)
for name, sql in queries.items():
    assert ";" not in sql, f"{name} must be a single statement without semicolons"
# SG minus SEA: agg_internal_native must neither publish an SEA scope nor add SEA-scope rows to SG.
assert "'SEA'" not in queries["agg_internal_native"], (
    "agg_internal_native must not read or publish the SEA scope"
)
result = subprocess.run(
    ["node", str(ROOT / "scripts/betty/test_synthesis_internal_native.mjs")],
    env={**os.environ, "NATIVE_QUERIES": json.dumps(queries)},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
