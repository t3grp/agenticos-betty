"""Binding manifest and install preflight for the research tables (#222). Stdlib plus the publish service.

The manifest is derived from scripts/betty/create_research_tables.py; these tests fail if the file
drifts, if a row carries a field its table does not have, or if preflight accepts a bad install.
"""

import importlib.util
import json
from pathlib import Path

from app.services import betty_research_publish as pub

ORG = "00000000-0000-4000-8000-00000000000e"


def _findings(rows, stored=(), org=ORG):
    return pub.publish_findings(rows, stored, organization_id=org)


def _briefs(rows, stored, *, today="2026-12-03", org=ORG):
    reviewed = pub.publish_findings(rows, stored, organization_id=org)
    fingerprint = pub.reviewable_findings_fingerprint(reviewed)
    return pub.publish_briefs(
        rows,
        stored,
        organization_id=org,
        expected_review_fingerprint=fingerprint,
        today=today,
    )


HERE = Path(__file__).resolve().parent
V7 = HERE.parents[2] / "workflows" / "betty-research" / "v7"
MANIFEST = V7 / "binding-manifest.json"
ZERO = "00000000-0000-0000-0000-000000000000"


def _module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_acc = _module("acceptance_fixtures", HERE / "test_research_publish_acceptance.py")
_env = _acc._env
_five = _acc._five


def _labels(manifest: dict, slot: str) -> set[str]:
    return {c["label"] for c in manifest["tables"][slot]["columns"]}


def _snapshot(
    manifest: dict, *, drop: str | None = None, duplicate: bool = False, mistype: str | None = None
) -> dict:
    items = []
    for slot, spec in manifest["tables"].items():
        if slot == drop:
            continue
        columns = []
        for c in spec["columns"]:
            ctype = "text" if c["label"] == mistype else c["type"]
            columns.append(
                {
                    "id": f"col-{c['label']}",
                    "label": c["label"],
                    "type": ctype,
                    "archived": False,
                    "options": [{"label": o} for o in c["options"]],
                }
            )
        items.append(
            {"id": f"tbl-{slot}", "name": spec["name"], "visibility": "team", "columns": columns}
        )
        if duplicate and slot == "findings":
            items.append(
                {
                    "id": "tbl-findings-2",
                    "name": spec["name"],
                    "visibility": "team",
                    "columns": columns,
                }
            )
    return {"items": items}


def _write(tmp_path: Path, name: str, data) -> Path:
    path = tmp_path / name
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def _preflight():
    return _module("preflight", V7 / "preflight.py")


def test_manifest_matches_the_table_script() -> None:
    derived = _module("build_manifest", V7 / "build_manifest.py").build()
    assert json.loads(MANIFEST.read_text(encoding="utf-8")) == derived


def test_findings_rows_carry_only_findings_columns(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    rows = _findings(_five())
    assert rows, "the corroborated fixture must publish a finding"
    for row in rows:
        assert set(row) <= _labels(manifest, "findings"), set(row) - _labels(manifest, "findings")


def test_brief_rows_carry_only_briefs_columns(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    # The guard keeps a citation list only at five or more entries, so cite five distinct findings.
    rows = [
        row
        for topic_index, metric in enumerate("abcde")
        for row in _five(start=topic_index * 5, metric=f"alpha metric {metric}")
    ]
    findings = _findings(rows)
    briefs = _briefs(rows, findings, today="2026-12-03")
    assert briefs
    for row in briefs:
        assert set(row) <= _labels(manifest, "briefs"), set(row) - _labels(manifest, "briefs")
        assert "finding_ids" in row


def test_rejected_fields_are_absent_from_their_tables() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for slot, spec in manifest["tables"].items():
        present = _labels(manifest, slot) & set(spec["rejected_fields"])
        assert not present, f"{slot} has rejected fields {present}"


def test_preflight_resolves_every_table_and_the_recipients(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    snap = _write(tmp_path, "snap.json", _snapshot(manifest))
    rec = _write(tmp_path, "rec.json", ["11111111-2222-4333-8444-555555555555"])
    result = preflight.run(snap, rec)
    assert result["ok"], result["refusals"]
    assert result["activation_ready"] is False
    assert result["draft_import_performed"] is False
    assert result["schedule_created_or_activated"] is False
    assert set(result["slots"]) == {
        "observations_table_id",
        "findings_table_id",
        "briefs_table_id",
        "recipient_member_ids",
    }


def test_preflight_refuses_a_missing_table(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    snap = _write(tmp_path, "snap.json", _snapshot(manifest, drop="briefs"))
    rec = _write(tmp_path, "rec.json", ["11111111-2222-4333-8444-555555555555"])
    result = preflight.run(snap, rec)
    assert not result["ok"] and result["slots"] == {}
    assert any("briefs" in r for r in result["refusals"])


def test_preflight_refuses_a_duplicated_table_name(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    snap = _write(tmp_path, "snap.json", _snapshot(manifest, duplicate=True))
    rec = _write(tmp_path, "rec.json", ["11111111-2222-4333-8444-555555555555"])
    result = preflight.run(snap, rec)
    assert not result["ok"]
    assert any("share the name" in r for r in result["refusals"])


def test_preflight_refuses_a_type_mismatch(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    snap = _write(tmp_path, "snap.json", _snapshot(manifest, mistype="figure"))
    rec = _write(tmp_path, "rec.json", ["11111111-2222-4333-8444-555555555555"])
    result = preflight.run(snap, rec)
    assert not result["ok"]
    assert any("differ from the manifest" in r for r in result["refusals"])


def test_preflight_refuses_zero_recipients_and_the_placeholder(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    snap = _write(tmp_path, "snap.json", _snapshot(manifest))
    for bad in ([], [ZERO]):
        rec = _write(tmp_path, "rec.json", bad)
        result = preflight.run(snap, rec)
        assert not result["ok"], bad
        assert any("recipients" in r for r in result["refusals"])


def test_preflight_reports_prerequisites_without_their_values(tmp_path, monkeypatch) -> None:
    preflight = _preflight()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    _set_prereqs(tmp_path, monkeypatch)
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "secret-host.example")
    snap = _write(tmp_path, "snap.json", _snapshot(manifest))
    rec = _write(tmp_path, "rec.json", ["11111111-2222-4333-8444-555555555555"])
    result = preflight.run(snap, rec)
    assert "secret-host.example" not in json.dumps(result)
    assert result["prerequisites"]["BETTY_RESEARCH_SOURCE_HOSTS"] == "set"


def _set_prereqs(tmp_path, monkeypatch) -> None:
    held = _write(tmp_path, "held.json", {"names": ["Quill Synthetic Group"]})
    sing = _write(tmp_path, "sing.json", {"singapore": {}})
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(held))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")


def test_contract_module_matches_the_manifest() -> None:
    """The publication step's table contract is the table script's, column for column."""
    contract = _module(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for slot, spec in manifest["tables"].items():
        expected = {c["label"]: (c["type"], tuple(sorted(c["options"]))) for c in spec["columns"]}
        actual = {
            label: (kind, tuple(sorted(opts)))
            for label, (kind, opts) in contract.EXPECTED[slot].items()
        }
        assert actual == expected, f"{slot} differs from the table script"


def _live_columns(slot: str) -> list[dict]:
    contract = _module(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    return [
        {"label": label, "type": kind, "archived": False, "options": list(opts)}
        for label, (kind, opts) in contract.EXPECTED[slot].items()
    ]


def test_the_real_research_table_passes_the_schema_check() -> None:
    contract = _module(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    for slot in ("observations", "findings", "briefs"):
        problems = contract.schema_problems(
            slot, name=f"Betty · research_{slot}", visibility="team", columns=_live_columns(slot)
        )
        assert problems == [], problems


def test_a_substituted_table_is_refused() -> None:
    contract = _module(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    cols = _live_columns("observations")
    assert contract.schema_problems("observations", name="Scratch", visibility="team", columns=cols)
    assert contract.schema_problems(
        "observations", name="Betty · research_observations", visibility="org", columns=cols
    )
    assert contract.schema_problems(
        "observations",
        name="Betty · research_observations",
        visibility="team",
        columns=[
            *cols,
            {"label": "finding_ids", "type": "long_text", "archived": False, "options": []},
        ],
    )
    assert contract.schema_problems(
        "observations", name="Betty · research_observations", visibility="team", columns=cols[1:]
    )
    retyped = [dict(c, type="text") if c["label"] == "figure" else c for c in cols]
    assert contract.schema_problems(
        "observations", name="Betty · research_observations", visibility="team", columns=retyped
    )


def test_archived_columns_do_not_count_against_the_table() -> None:
    contract = _module(
        "betty_research_schema", HERE.parents[1] / "app" / "services" / "betty_research_schema.py"
    )
    cols = [
        *_live_columns("briefs"),
        {"label": "old_note", "type": "text", "archived": True, "options": []},
    ]
    assert (
        contract.schema_problems(
            "briefs", name="Betty · research_briefs", visibility="team", columns=cols
        )
        == []
    )
