"""Corroboration, stable identity, revocation, server-owned briefs, through the REAL guard (#222).

Synthetic observations; held-file and source-host env are mocked only. Plain functions with
(tmp_path, monkeypatch) so they run under pytest and under the offline runner.
"""

import json

from app.services import betty_research_guard as guard
from app.services import betty_research_publish as pub

HELD = ("Synthetic Alpha Ltd",)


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
    """Observation i. Its checksum is its own: distinct checksums are distinct underlying support."""
    row = {
        "row_id": "%032x" % (0xABC000 + i), "source_group": "synthetic", "collected_on": "2026-12-01",
        "country": "SG", "metric": metric, "as_of_month": "2026-11",
        "period_start": "2026-11-01", "period_end": "2026-11-30",
        "raw_value": n, "figure": n, "n": n, "unit": "count",
        "source_url": "https://example.test/statistics/household-survey", "binding_key": "SG:household_income",
        "retrieved_at": "2026-12-01T00:00:00Z", "exported_at": "2026-12-02T00:00:00Z",
        "content_sha256": "a" * 64, "checksum_sha256": "%064x" % (0xC0000 + i),
    }
    row.update(kw)
    return row


def _raises(fn, *args, **kwargs) -> bool:
    try:
        fn(*args, **kwargs)
    except guard.ResearchGuardError:
        return True
    return False


def _five_metrics(start: int = 0) -> list[dict]:
    return [_obs(start + 10 * g + i, metric="alpha metric %s" % letter)
            for g, letter in enumerate("abcde") for i in range(5)]


def test_five_distinct_agreeing_observations_give_one_finding_with_source_n(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    out = pub.publish_findings([_obs(i) for i in range(5)])
    assert len(out) == 1
    assert out[0]["n"] == 7 and out[0]["figure_status"] == "value"  # source n, not 5 and not 35
    assert out[0]["status"] == "verified"


def test_four_distinct_observations_give_no_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert pub.publish_findings([_obs(i) for i in range(4)]) == []


def test_duplicate_observation_counts_once(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(0)]
    assert pub.publish_findings(rows) == []


def test_disagreement_goes_to_review_and_publishes_nothing(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=8)]
    assert pub.publish_findings(rows) == []
    _cands, reviews = pub.corroborate(pub.validated_observations(rows))
    assert reviews and reviews[0]["reason"] == "disagreement"


def test_withheld_observation_is_not_counted(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=3)]  # n=3 is withheld by the floor
    assert pub.publish_findings(rows) == []


def test_graph_supplied_verification_flags_are_ignored(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, status="verified", check_status="verified", privacy_status="pass",
                 figure_status="value") for i in range(4)]
    assert pub.publish_findings(rows) == []


def test_batch_differencing_spans_the_whole_publication_batch(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, n=7, metric="alpha metric") for i in range(5)] + \
           [_obs(10 + i, n=9, metric="beta metric") for i in range(5)]
    out = pub.publish_findings(rows)
    assert len(out) == 2 and all(r["figure_status"] == "withheld" for r in out)


def test_citation_lists_are_stored_as_json_text(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    out = pub.publish_findings([_obs(i) for i in range(5)])
    assert isinstance(out[0]["observation_ids"], str) and len(json.loads(out[0]["observation_ids"])) == 5


def test_brief_cites_only_recomputed_and_stored_findings(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = pub.publish_findings(rows)
    out = pub.publish_briefs(rows, stored, today="2026-12-03")
    assert len(out) == 1 and sorted(json.loads(out[0]["finding_ids"])) == sorted(f["row_id"] for f in stored)


def test_brief_with_no_stored_finding_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert _raises(pub.publish_briefs, _five_metrics(), [], today="2026-12-03")


def test_repeated_unchanged_run_writes_the_same_rows(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    first = pub.publish_findings(rows)
    second = pub.publish_findings(rows, first)
    assert [r["row_id"] for r in second] == [r["row_id"] for r in first]
    assert not any(r.get("status") == "disputed" for r in second)


def test_identical_support_under_new_row_ids_is_the_same_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    first = pub.publish_findings([_obs(i) for i in range(5)])
    renamed = pub.publish_findings([_obs(i, row_id="%032x" % (0xDEF000 + i)) for i in range(5)], first)
    assert len(renamed) == 1 and renamed[0]["row_id"] == first[0]["row_id"]


def test_one_piece_of_support_under_many_row_ids_cannot_corroborate(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, checksum_sha256="d" * 64) for i in range(5)]  # five row IDs, one underlying support
    assert pub.publish_findings(rows) == []


def test_changed_evidence_revokes_the_stale_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = pub.publish_findings([_obs(i) for i in range(5)])
    changed = [_obs(i) for i in range(4)] + [_obs(4, n=8)]  # disagreement: no finding now
    out = pub.publish_findings(changed, stored)
    assert [r["row_id"] for r in out] == [stored[0]["row_id"]]
    assert out[0]["status"] == "disputed" and out[0]["check_status"] == "disputed"


def test_withdrawn_evidence_revokes_the_stale_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = pub.publish_findings([_obs(i) for i in range(5)])
    out = pub.publish_findings([_obs(i) for i in range(4)], stored)
    assert len(out) == 1 and out[0]["status"] == "disputed"


def test_revocations_are_written_before_replacements(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = pub.publish_findings([_obs(i) for i in range(5)])
    new_metric = [_obs(20 + i, metric="gamma metric") for i in range(5)]
    out = pub.publish_findings(new_metric, stored)
    assert out[0]["status"] == "disputed" and out[0]["row_id"] == stored[0]["row_id"]
    assert out[1]["status"] == "verified"


def test_stored_flags_cannot_cite_a_finding_this_step_does_not_recompute(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = pub.publish_findings(rows)
    forged = {"row_id": "ff" * 16, "status": "verified", "check_status": "verified",
              "privacy_status": "pass", "figure_status": "value"}
    out = pub.publish_briefs(rows, stored + [forged], today="2026-12-03")
    assert "ff" * 16 not in json.loads(out[0]["finding_ids"])


def test_a_stored_finding_marked_disputed_is_not_cited(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = pub.publish_findings(rows)
    for f in stored:
        f["check_status"] = "disputed"
    assert _raises(pub.publish_briefs, rows, stored, today="2026-12-03")
