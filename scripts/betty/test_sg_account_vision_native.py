"""Exercise the Singapore account vision SELECT against synthetic PostgreSQL facts only."""

import json
import os
import re
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
NAME = "agg_sg_account_vision_native"
PLACEHOLDER = re.compile(r"\('(\w+)'::text, null::text\)")

entries = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())["tables"]
matches = [item for item in entries if item["name"] == NAME]
assert len(matches) == 1
query = matches[0]["query"]
assert ";" not in query
assert matches[0]["key"] == ["country_code", "sector_scope", "slice_key", "row_key"]
assert len(PLACEHOLDER.findall(query)) == 14, "the mapping lists the 14 deck families"
# The harness reads the mapping with a synthetic source value per family, so the mapping logic runs.
mapped = PLACEHOLDER.sub(lambda m: f"('{m.group(1)}'::text, 'Synthetic {m.group(1)}'::text)", query)
assert mapped != query

result = subprocess.run(
    ["node", str(ROOT / "scripts/betty/test_sg_account_vision_native.mjs")],
    env={**os.environ, "NATIVE_QUERIES": json.dumps({"placeholder": query, "mapped": mapped})},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
