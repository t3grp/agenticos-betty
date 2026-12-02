"""Corroboration, server-owned verification and batch differencing, through the REAL guard (#222).

Synthetic observations; held-file and source-host env are mocked only. Plain functions with
(tmp_path, monkeypatch) so they run under pytest and under workflows/betty-research/v6/check_acceptance.py.
"""

import json

from app.services import betty_research_guard as guard
from app.services import betty_research_publish as pub

HELD = ("Synthetic Alpha Ltd",)
SHA = "a" * 64


def _env(tmp_path, monkeypatch) -> None:
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": list(HELD)}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
                    encoding="utf-8")
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")


def _obs(i: int, n: int = 7, metric: str = "synthetic postings", **kw) -> dict:
    row = {
        "row_id": "%032x" % (0xABC000 + i), "source_group": "synthetic", "collected_on": "2026-12-01",
        "country": "SG", "metric": metric, "as_of_month": "2026-11",
        "period_start": "2026-11-01", "period_end": "2026-11-30",
        "raw_value": n, "figure": n, "n": n, "unit": "count",
        "source_url": "https://example.test/statistics/household-survey", "binding_key": "SG:household_income",
        "retrieved_at": "2026-12-01T00:00:00Z", "exported_at": "2026-12-02T00:00:00Z",
        "content_sha256": SHA, "checksum_sha256": "c" * 64,
    }
    row.update(kw)
    return row


def test_five_distinct_agreeing_observations_give_one_finding_with_source_n(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    out = pub.publish_findings([_obs(i) for i in range(5)])
    assert len(out) == 1
    assert out[0]["n"] == 7 and out[0]["figure_status"] == "value"  # source n, not 5 and not 35
    assert len(out[0]["observation_ids"]) == 5 and out[0]["status"] == "verified"


def test_four_distinct_observations_give_no_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert pub.publish_findings([_obs(i) for i in range(4)]) == []


def test_duplicate_observation_ids_count_once(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(0)]
    assert pub.publish_findings(rows) == []


def test_disagreement_goes_to_review_and_publishes_nothing(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=8)]
    assert pub.publish_findings(rows) == []
    valid = pub.validated_observations(rows)
    _cands, reviews = pub.corroborate(valid)
    assert reviews and reviews[0]["reason"] == "disagreement"


def test_withheld_observation_is_not_counted(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=3)]  # n=3 is withheld by the floor
    assert pub.publish_findings(rows) == []


def test_graph_supplied_verification_flags_are_ignored(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, status="verified", check_status="verified", privacy_status="pass",
                 figure_status="value") for i in range(4)]
    assert pub.publish_findings(rows) == []  # still only four distinct observations


def test_batch_differencing_spans_the_whole_publication_batch(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, n=7, metric="alpha metric") for i in range(5)] + \
           [_obs(10 + i, n=9, metric="beta metric", period_start="2026-11-01") for i in range(5)]
    out = pub.publish_findings(rows)
    assert len(out) == 2 and all(r["figure_status"] == "withheld" for r in out)


def test_brief_cites_only_loaded_verified_passing_valued_findings(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, metric="alpha metric %s" % g) for g in "abcde" for i in range(5)]
    stored = pub.publish_findings(rows)
    assert len(stored) == 5
    draft = dict(stored[0], row_id="%032x" % 0xD0, status="draft")
    out = pub.publish_briefs([draft] + stored, today="2026-12-03")
    assert len(out) == 1 and sorted(out[0]["finding_ids"]) == sorted(f["row_id"] for f in stored)
    assert draft["row_id"] not in out[0]["finding_ids"]


def test_brief_with_no_loaded_verified_finding_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    draft = {"row_id": "%032x" % 0xD1, "status": "draft", "privacy_status": "pass", "figure_status": "value"}
    try:
        pub.publish_briefs([draft], today="2026-12-03")
        raised = False
    except guard.ResearchGuardError:
        raised = True
    assert raised
