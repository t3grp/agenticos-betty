"""Integration acceptance for the research publication adapter (#222), with the REAL guard.

Fixtures reuse #226's valid synthetic rows (tests/betty/test_betty_research_guard.py). Only the
held-name and source-host inputs are mocked: a synthetic held-copy file and env settings. No
verdict is simulated; every result comes from app.services.betty_research_publish, which calls
app.services.betty_research_guard.publish_research_rows.

Plain functions taking `tmp_path` and `monkeypatch`, so they run under pytest and under the
offline runner in workflows/betty-research/v6/check_acceptance.py.
"""

import json
from pathlib import Path

from app.services import betty_research_guard as guard
from app.services import betty_research_publish as adapter

HELD = ("Synthetic Alpha Ltd", "Quill Synthetic Group", "Vexa", "Zyx")
HOSTS = "example.test"
OBS_IDS = ["0123456789abcdef0123456789abcdef", "fedcba9876543210fedcba9876543210",
           "11112222333344445555666677778888", "99990000aaaabbbbccccddddeeeeffff",
           "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"]
SHA = "a" * 64


def _held_files(tmp_path: Path, monkeypatch) -> None:
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": list(HELD)}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
                    encoding="utf-8")
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", HOSTS)


def _finding(n: int = 12, **overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "claim": "Synthetic demand rose in the sample",
        "figure": n, "raw_value": n, "n": n, "unit": "currency",
        "period_start": "2026-11-01", "period_end": "2026-11-30",
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z", "exported_at": "2026-11-30T05:30:00Z",
        "binding_key": "SG:synthetic_postings", "content_sha256": "b" * 64,
        "checksum_sha256": "c" * 64, "observation_ids": list(OBS_IDS),
        "status": "draft", "check_status": "verified", "check_note": "citations present",
    }
    row.update(overrides)
    return row


def _brief(finding_ids: list[str]) -> dict[str, object]:
    return {"source_group": "daily",
            "summary": "Daily research brief. Figures are in the structured finding fields.",
            "finding_ids": finding_ids, "status": "draft"}


def _stored(monkeypatch, tmp_path, n: int = 12, **overrides: object) -> dict[str, object]:
    _held_files(tmp_path, monkeypatch)
    rows = adapter.publish([_finding(n, **overrides)], kind="finding", today="2026-12-03")
    assert len(rows) == 1
    return rows[0]


def test_valid_supported_row_may_brief(tmp_path, monkeypatch) -> None:
    stored = _stored(monkeypatch, tmp_path)
    assert stored["figure_status"] == "value" and stored["privacy_status"] == "pass"
    stored["status"] = "verified"  # set by the cross-check step
    out = adapter.publish([_brief([stored["row_id"]])], kind="brief", findings=[stored],
                          today="2026-12-03")
    assert len(out) == 1 and out[0]["brief_date"] == "2026-12-03"


def test_count_of_three_is_withheld_and_cannot_be_cited(tmp_path, monkeypatch) -> None:
    withheld = _stored(monkeypatch, tmp_path, n=3)
    assert withheld["figure_status"] == "withheld" and "claim" not in withheld
    withheld["status"] = "verified"
    try:
        out = adapter.publish([_brief([withheld["row_id"]])], kind="brief", findings=[withheld],
                              today="2026-12-03")
    except guard.ResearchGuardError:
        out = []
    assert out == []


def test_held_name_blocks(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    out = adapter.publish([_finding(claim="Quill Synthetic Group grew")], kind="finding",
                          today="2026-12-03")
    assert out == []


def test_graph_supplied_pass_flag_cannot_pass_a_held_row(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    out = adapter.publish([_finding(claim="Vexa grew", privacy_status="pass", figure_status="value")],
                          kind="finding", today="2026-12-03")
    assert out == []


def test_missing_citation_blocks(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    out = adapter.publish([_finding(content_sha256="")], kind="finding", today="2026-12-03")
    assert out == []


def test_disputed_finding_cannot_be_cited(tmp_path, monkeypatch) -> None:
    stored = _stored(monkeypatch, tmp_path)
    stored["status"] = "disputed"
    try:
        out = adapter.publish([_brief([stored["row_id"]])], kind="brief", findings=[stored],
                              today="2026-12-03")
    except guard.ResearchGuardError:
        out = []
    assert out == []


def test_batch_difference_withholds_both_rows(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    out = adapter.publish([_finding(7), _finding(9)], kind="finding", today="2026-12-03")
    assert len(out) == 2 and all(row["figure_status"] == "withheld" for row in out)


def test_missing_held_file_fails_closed(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(tmp_path / "absent.json"))
    try:
        adapter.publish([_finding()], kind="finding", today="2026-12-03")
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_missing_source_hosts_fails_closed(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "")
    try:
        adapter.publish([_finding()], kind="finding", today="2026-12-03")
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_brief_without_stored_findings_fails_closed(tmp_path, monkeypatch) -> None:
    _held_files(tmp_path, monkeypatch)
    try:
        adapter.publish([_brief(["ff" * 16])], kind="brief", today="2026-12-03")
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_graph_input_brief_date_is_overwritten(tmp_path, monkeypatch) -> None:
    stored = _stored(monkeypatch, tmp_path)
    stored["status"] = "verified"
    out = adapter.publish([dict(_brief([stored["row_id"]]), brief_date="1999-01-01")], kind="brief",
                          findings=[stored], today="2026-12-03")
    assert len(out) == 1 and out[0]["brief_date"] == "2026-12-03"
