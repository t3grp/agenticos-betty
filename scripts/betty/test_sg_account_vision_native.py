"""Exercise the Singapore account vision SELECT against synthetic PostgreSQL facts only."""

import json
import os
import re
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
NAME = "agg_sg_account_vision_native"
MAPPING_ROW = re.compile(r"\('(\w+)'::text, (null|'([^']*)')::text\)")

# The COO-reviewed mapping: deck family slug to the exact skill_category_group values it counts.
EXPECTED = {
    "sap": ["SAP"],
    "software": ["Software & Platform Engineering"],
    "customer": ["Customer", "Salesforce"],
    "solution": ["Architecture"],
    "business": [],
    "data": [],
    "cyber": ["Cybersecurity"],
    "programme": ["Complex Program Del"],
    "testing": ["Quality Engineering"],
    "cloud": ["Infrastructure Engineering", "AWS"],
    "core": [],
    "human": [],
    "agentic": [],
    "machine": [],
}

entries = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())["tables"]
matches = [item for item in entries if item["name"] == NAME]
assert len(matches) == 1
query = matches[0]["query"]
assert ";" not in query
assert matches[0]["key"] == ["country_code", "sector_scope", "slice_key", "row_key"]

mapping: dict[str, list[str]] = {}
for family, _, value in MAPPING_ROW.findall(query):
    mapping.setdefault(family, [])
    if value:
        mapping[family].append(value)
assert mapping == EXPECTED, "the SQL mapping differs from the reviewed mapping"

result = subprocess.run(
    ["node", str(ROOT / "scripts/betty/test_sg_account_vision_native.mjs")],
    env={**os.environ, "NATIVE_QUERY": query, "NATIVE_MAPPING": json.dumps(mapping)},
    text=True,
    capture_output=True,
    check=False,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
