"""Exercise the slice 4a SELECT against synthetic PostgreSQL facts only."""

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
    if item["name"] == "agg_planning_native"
}
assert len(queries) == 1
assert ";" not in queries["agg_planning_native"]
result = subprocess.run(
    ["node", str(ROOT / "scripts/betty/test_planning_native.mjs")],
    env={**os.environ, "NATIVE_QUERIES": json.dumps(queries)},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
