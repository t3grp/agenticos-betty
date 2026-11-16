"""Verify native Market and DDSS SELECTs with synthetic PostgreSQL fixtures."""

import json
import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
entries = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())[
    "tables"
]
queries = {
    item["name"]: item["query"]
    for item in entries
    if item["name"] in ("agg_market_native", "agg_ddss_native")
}
assert len(queries) == 2
assert all(";" not in query for query in queries.values())
result = subprocess.run(
    ["node", str(ROOT / "scripts/betty/test_market_native.mjs")],
    env={**os.environ, "NATIVE_QUERIES": json.dumps(queries)},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
