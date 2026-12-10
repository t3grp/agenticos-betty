"""Integration acceptance for the research publication (#222), through the REAL guard.

Only the held-copy file and source-host env are mocked (synthetic). No verdict is simulated: every
result comes from app.services.betty_research_publish, which calls the real guard.
Plain functions with (tmp_path, monkeypatch). Run offline with workflows/betty-research/v6/check_acceptance.py
or with pytest.
"""

import hashlib
import json

import pytest

from app.services import betty_research_guard as guard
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


HELD = ("Quill Synthetic Group",)


def _env(tmp_path, monkeypatch) -> None:
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": list(HELD)}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(
        json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
        encoding="utf-8",
    )
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")


def _obs(i: int, n: int = 7, metric: str = "alpha metric", **kw) -> dict:
    row = {
        "row_id": "%032x" % (0xABC000 + i),
        "source_group": "synthetic",
        "collected_on": "2026-12-01",
        "country": "SG",
        "metric": metric,
        "as_of_month": "2026-11",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "raw_value": n,
        "figure": n,
        "n": n,
        "unit": "count",
        "source_url": (
            "https://example.test/statistics/household-survey/"
            f"rec{chr(97 + i // 26)}{chr(97 + i % 26)}"
        ),
        "binding_key": "SG:household_income",
        "retrieved_at": "2026-12-01T00:00:00Z",
        "exported_at": "2026-12-02T00:00:00Z",
        "content_sha256": "a" * 64,
        "checksum_sha256": hashlib.sha256(f"{metric}|{i}".encode()).hexdigest(),
    }
    row.update(kw)
    return row


def _five(*, start: int = 0, **kw) -> list[dict]:
    return [_obs(start + i, **kw) for i in range(5)]


def _brief_of(rows: list[dict], findings: list[dict]) -> list[dict]:
    return _briefs(rows, findings, today="2026-12-03")


def test_valid_supported_findings_may_brief(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _obs(topic_index * 5 + i, metric=f"alpha metric {topic}")
        for topic_index, topic in enumerate("abcde")
        for i in range(5)
    ]
    assert len({row["row_id"] for row in rows}) == len(rows)
    findings = _findings(rows)
    assert len(findings) == 5 and all(
        f["figure_status"] == "value" and f["privacy_status"] == "pass" for f in findings
    )
    assert all("metric" not in finding and "country" not in finding for finding in findings)
    out = _brief_of(rows, findings)
    assert len(out) == 1 and out[0]["brief_date"] == "2026-12-03"
    assert "alpha metric a (SG)" in out[0]["summary"]
    assert "alpha metric e (SG)" in out[0]["summary"]


def test_brief_summary_rejects_citations_from_different_topics() -> None:
    cited = {
        "a" * 32: {"metric": "alpha metric", "country": "SG"},
        "b" * 32: {"metric": "beta metric", "country": "TH"},
    }
    with pytest.raises(guard.ResearchGuardError, match="one guarded topic"):
        pub._brief_summary([{"observation_ids": ["a" * 32, "b" * 32]}], cited)


def test_brief_summary_rejects_citations_outside_validated_observations() -> None:
    with pytest.raises(guard.ResearchGuardError, match="outside the validated batch"):
        pub._brief_summary([{"observation_ids": ["a" * 32]}], {})


def test_count_of_three_is_withheld_and_cannot_be_cited(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, n=3) for i in range(5)]
    assert _findings(rows) == []  # withheld observations are not corroborated


def test_held_name_blocks(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, metric="Quill Synthetic Group postings") for i in range(5)]
    assert _findings(rows) == []


def test_graph_supplied_pass_flag_cannot_pass_a_held_row(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _obs(
            i,
            metric="Quill Synthetic Group postings",
            privacy_status="pass",
            figure_status="value",
            status="verified",
        )
        for i in range(5)
    ]
    assert _findings(rows) == []


def test_missing_citation_blocks(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, content_sha256="") for i in range(5)]
    assert _findings(rows) == []


def test_disputed_or_unverified_finding_cannot_be_cited(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _obs(topic_index * 5 + i, metric=f"alpha metric {topic}")
        for topic_index, topic in enumerate("abcde")
        for i in range(5)
    ]
    findings = _findings(rows)
    for f in findings:
        f["status"] = "disputed"
    try:
        out = _brief_of(rows, findings)
    except guard.ResearchGuardError:
        out = []
    assert out == []


def test_batch_difference_withholds_both_rows(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, n=7, metric="alpha metric") for i in range(5)] + [
        _obs(10 + i, n=9, metric="beta metric") for i in range(5)
    ]
    out = _findings(rows)
    assert len(out) == 2 and all(r["figure_status"] == "withheld" for r in out)


def test_missing_held_file_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(tmp_path / "absent.json"))
    try:
        _findings(_five())
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_missing_source_hosts_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "")
    try:
        _findings(_five())
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_brief_without_loaded_findings_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    try:
        _brief_of([], [])
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised


def test_brief_rejects_duplicate_observation_row_ids(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five()
    with pytest.raises(guard.ResearchGuardError, match="unique row IDs"):
        pub.publish_briefs(
            [*rows, dict(rows[0])],
            [],
            organization_id=ORG,
            expected_review_fingerprint="0" * 64,
        )


def test_brief_date_is_server_stamped(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _obs(topic_index * 5 + i, metric=f"alpha metric {topic}")
        for topic_index, topic in enumerate("abcde")
        for i in range(5)
    ]
    findings = _findings(rows)
    out = _briefs(rows, findings, today="2026-12-03")
    assert out[0]["brief_date"] == "2026-12-03"
