"""Run the native readiness projection against synthetic source-shaped PGlite tables."""

import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
entries = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())[
    "tables"
]
entry = next(item for item in entries if item["name"] == "agg_readiness_native")
assert ";" not in entry["query"]
runner = ROOT / "scripts/betty/test_readiness_native.mjs"
assert runner.is_file(), "Synthetic PGlite runner is required"
result = subprocess.run(
    ["node", str(runner)],
    env={**os.environ, "READINESS_QUERY": entry["query"]},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
