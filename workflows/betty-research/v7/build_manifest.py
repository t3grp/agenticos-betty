"""Derive the v7 binding manifest from the table script (#222). Stdlib only; no network.

Reads TABLES from scripts/betty/create_research_tables.py (the same definitions the table setup
uses) and writes binding-manifest.json. Runtime UUIDs are never written here: each table is a
slot, resolved at install by preflight.py by exact name and exact schema.
"""

import importlib.util
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[2]
SCRIPT = REPO / "scripts" / "betty" / "create_research_tables.py"

ROLES = {
    "observations": "read by both publish modes; recomputed and checked, never trusted as stored flags",
    "findings": "written by the findings step (with revocations first); checked by both modes",
    "briefs": "written by the briefs step",
}
# Fields a row must never carry into a table. Checked by the test, not by trust.
REJECTED = {
    "observations": ["finding_ids", "observation_ids", "claim"],
    "findings": ["finding_ids", "summary"],
    "briefs": ["observation_ids", "claim", "figure"],
}


def load_tables():
    spec = importlib.util.spec_from_file_location("create_research_tables", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.TABLES, module.NAME_PREFIX


def build() -> dict:
    tables, prefix = load_tables()
    out = {"source": "scripts/betty/create_research_tables.py", "tables": {}}
    for spec in tables:
        slot = spec.name.removeprefix(prefix)
        out["tables"][slot] = {
            "name": spec.name,
            "role": ROLES[slot],
            "runtime_slot": f"{{{{slot:{slot}_table_id}}}}",
            "columns": [
                {"label": c.label, "type": c.type, "options": list(c.options)} for c in spec.columns
            ],
            "rejected_fields": REJECTED[slot],
        }
    out["recipients"] = {"runtime_slot": "{{slot:recipient_member_ids}}", "min": 1, "max": 50}
    return out


if __name__ == "__main__":
    (HERE / "binding-manifest.json").write_text(json.dumps(build(), indent=2, ensure_ascii=False) + "\n",
                                                encoding="utf-8")
    print("wrote binding-manifest.json")
