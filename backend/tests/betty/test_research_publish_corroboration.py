"""Corroboration, stable identity, revocation, server-owned briefs, through the REAL guard (#222).

Synthetic observations; held-file and source-host env are mocked only. Plain functions with
(tmp_path, monkeypatch) so they run under pytest and under the offline runner.
"""

import json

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


HELD = ("Synthetic Alpha Ltd",)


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


def _obs(i: int, n: int = 7, metric: str = "synthetic postings", **kw) -> dict:
    """Observation i: its own source record (lineage), so distinct i is distinct underlying support."""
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
        "checksum_sha256": "%064x" % (0xC0000 + i),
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
    return [
        _obs(start + 10 * g + i, metric=f"alpha metric {letter}")
        for g, letter in enumerate("abcde")
        for i in range(5)
    ]


def test_five_distinct_agreeing_observations_give_one_finding_with_source_n(
    tmp_path, monkeypatch
) -> None:
    _env(tmp_path, monkeypatch)
    out = _findings([_obs(i) for i in range(5)])
    assert len(out) == 1
    assert out[0]["n"] == 7 and out[0]["figure_status"] == "value"  # source n, not 5 and not 35
    assert out[0]["status"] == "verified"


def test_four_distinct_observations_give_no_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert _findings([_obs(i) for i in range(4)]) == []


def test_duplicate_observation_counts_once(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(0)]
    assert _findings(rows) == []


def test_disagreement_goes_to_review_and_publishes_nothing(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=8)]
    assert _findings(rows) == []
    _cands, reviews = pub.corroborate(pub.validated_observations(rows))
    assert reviews and reviews[0]["reason"] == "disagreement"


def test_withheld_observation_is_not_counted(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_obs(4, n=3)]  # n=3 is withheld by the floor
    assert _findings(rows) == []


def test_graph_supplied_verification_flags_are_ignored(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _obs(
            i,
            status="verified",
            check_status="verified",
            privacy_status="pass",
            figure_status="value",
        )
        for i in range(4)
    ]
    assert _findings(rows) == []


def test_batch_differencing_spans_the_whole_publication_batch(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i, n=7, metric="alpha metric") for i in range(5)] + [
        _obs(10 + i, n=9, metric="beta metric") for i in range(5)
    ]
    out = _findings(rows)
    assert len(out) == 2 and all(r["figure_status"] == "withheld" for r in out)


def test_citation_lists_are_stored_as_json_text(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    out = _findings([_obs(i) for i in range(5)])
    assert (
        isinstance(out[0]["observation_ids"], str)
        and len(json.loads(out[0]["observation_ids"])) == 5
    )


def test_brief_cites_only_recomputed_and_stored_findings(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = _findings(rows)
    out = _briefs(rows, stored, today="2026-12-03")
    assert len(out) == 1 and sorted(json.loads(out[0]["finding_ids"])) == sorted(
        f["row_id"] for f in stored
    )
    summary = out[0]["summary"]
    assert summary.startswith("Verified research covers ")
    assert all(f"alpha metric {letter} (SG)" in summary for letter in "abcde")
    assert "Daily research brief. Figures are in the structured finding fields." not in summary
    assert not any(character.isdigit() for character in summary)


def test_brief_summary_uses_only_guarded_cited_topics(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = _findings(rows)
    stale = dict(stored[0], row_id="f" * 32, metric="stale topic", country="SG")
    out = _briefs(rows, [*stored, stale], today="2026-12-03")

    assert len(out) == 1
    assert "stale topic" not in out[0]["summary"]
    assert json.loads(out[0]["finding_ids"]) == sorted(f["row_id"] for f in stored)


def test_brief_with_no_stored_finding_fails_closed(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert _raises(_briefs, _five_metrics(), [], today="2026-12-03")


def test_repeated_unchanged_run_writes_the_same_rows(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    first = _findings(rows)
    second = _findings(rows, first)
    assert [r["row_id"] for r in second] == [r["row_id"] for r in first]
    assert not any(r.get("status") == "disputed" for r in second)


def test_identical_support_under_new_row_ids_is_the_same_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    first = _findings([_obs(i) for i in range(5)])
    renamed = _findings([_obs(i, row_id="%032x" % (0xDEF000 + i)) for i in range(5)], first)
    assert len(renamed) == 1 and renamed[0]["row_id"] == first[0]["row_id"]


def _refetch(i: int, **kw) -> dict:
    """The same source record fetched again: new row ID, new checksum, new retrieval time."""
    fields = {
        "row_id": "%032x" % (0xF00000 + i),
        "checksum_sha256": "%064x" % (0xE0000 + i),
        "retrieved_at": "2026-12-05T00:00:00Z",
    }
    fields.update(kw)
    return _obs(i, **fields)


def test_refetches_of_one_record_are_one_piece_of_support(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [
        _refetch(0, row_id="%032x" % (0xF10000 + k), checksum_sha256="%064x" % (0xE1000 + k))
        for k in range(5)
    ]
    assert _findings(rows) == []


def test_source_group_and_month_changes_do_not_add_support() -> None:
    source_url = "https://example.test/statistics/one-underlying-record"
    rows = [
        _obs(
            i,
            source_url=source_url,
            source_group=f"synthetic-batch-{i}",
            as_of_month=f"2026-{i + 1:02d}",
            figure_status="value",
        )
        for i in range(5)
    ]

    findings, reviews = pub.corroborate(rows, ORG)

    assert findings == []
    assert reviews == []


def test_a_refetch_with_a_new_checksum_adds_no_support(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_refetch(0)]  # four records, plus a refetch of record 0
    assert _findings(rows) == []


def test_a_refetch_with_a_changed_figure_is_a_disagreement(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(4)] + [_refetch(0, n=8, raw_value=8, figure=8), _obs(4)]
    assert _findings(rows) == []
    _cands, reviews = pub.corroborate(pub.validated_observations(rows), ORG)
    assert reviews and reviews[0]["reason"] == "disagreement"


def test_refetching_every_record_keeps_the_finding_identity(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    first = _findings([_obs(i) for i in range(5)])
    refetched = _findings([_refetch(i) for i in range(5)], first)
    assert [r["row_id"] for r in refetched] == [first[0]["row_id"]]
    assert refetched[0]["status"] == "verified"


def test_a_row_missing_lineage_is_not_counted(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    assert _findings([_obs(i) for i in range(4)] + [_obs(4, binding_key="")]) == []
    assert _findings([_obs(i) for i in range(4)] + [_obs(4, source_url="")]) == []
    duplicate_url = _obs(0)["source_url"]
    assert (
        _findings(
            [_obs(i) for i in range(4)] + [_obs(4, as_of_month=None, source_url=duplicate_url)]
        )
        == []
    )
    out = _findings([_obs(i) for i in range(5)] + [_obs(5, binding_key="")])
    assert len(out) == 1 and len(json.loads(out[0]["observation_ids"])) == 5


def test_changed_evidence_revokes_the_stale_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = _findings([_obs(i) for i in range(5)])
    changed = [_obs(i) for i in range(4)] + [_obs(4, n=8)]  # disagreement: no finding now
    out = _findings(changed, stored)
    assert [r["row_id"] for r in out] == [stored[0]["row_id"]]
    assert out[0]["status"] == "disputed" and out[0]["check_status"] == "disputed"


def test_withdrawn_evidence_revokes_the_stale_finding(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = _findings([_obs(i) for i in range(5)])
    out = _findings([_obs(i) for i in range(4)], stored)
    assert len(out) == 1 and out[0]["status"] == "disputed"


def test_revocations_are_written_before_replacements(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = _findings([_obs(i) for i in range(5)])
    new_metric = [_obs(20 + i, metric="gamma metric") for i in range(5)]
    out = _findings(new_metric, stored)
    assert out[0]["status"] == "disputed" and out[0]["row_id"] == stored[0]["row_id"]
    assert out[1]["status"] == "verified"


def test_stored_flags_cannot_cite_a_finding_this_step_does_not_recompute(
    tmp_path, monkeypatch
) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = _findings(rows)
    forged = {
        "row_id": "ff" * 16,
        "status": "verified",
        "check_status": "verified",
        "privacy_status": "pass",
        "figure_status": "value",
    }
    out = _briefs(rows, [*stored, forged], today="2026-12-03")
    assert "ff" * 16 not in json.loads(out[0]["finding_ids"])


def test_a_stored_finding_marked_disputed_is_not_cited(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = _findings(rows)
    for f in stored:
        f["check_status"] = "disputed"
    assert _raises(_briefs, rows, stored, today="2026-12-03")


def _apply(state: dict, writes: list[dict]) -> None:
    """Persistence model: each write upserts by row_id; a revocation changes only the cells it carries."""
    for row in writes:
        state.setdefault(row["row_id"], {}).update(row)


def _verified(state: dict) -> set[str]:
    return {rid for rid, row in state.items() if row.get("status") == "verified"}


def test_a_changed_revision_replaces_the_same_row(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    stored = _findings([_obs(i) for i in range(5)])
    revised = _findings([_obs(i, n=8, raw_value=8, figure=8) for i in range(5)], stored)
    assert [r["row_id"] for r in revised] == [stored[0]["row_id"]]
    assert revised[0]["status"] == "verified" and revised[0]["n"] == 8


def test_citations_do_not_multiply_across_revisions(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    stored = _findings(rows)
    revised_rows = [dict(r, n=8, raw_value=8, figure=8) for r in rows]
    revised = _findings(revised_rows, stored)
    out = _briefs(revised_rows, revised)
    assert len(json.loads(out[0]["finding_ids"])) == 5


def test_the_same_evidence_in_another_organization_gets_another_key(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = [_obs(i) for i in range(5)]
    here = _findings(rows)[0]["row_id"]
    there = _findings(rows, org="00000000-0000-4000-8000-0000000000ff")[0]["row_id"]
    assert here != there


def test_a_stable_key_is_versioned_canonical_sha256_truncated_to_32_hex(
    tmp_path, monkeypatch
) -> None:
    import hashlib

    key = pub.stable_key("brief", ORG, {"brief_date": "2026-12-03", "source_group": "daily"})
    canonical = (
        f'{{"brief_date":"2026-12-03","kind":"brief","org":"{ORG}","source_group":"daily","v":1}}'
    )
    assert key == hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]
    assert len(key) == 32


def test_stored_citation_text_decodes_on_read(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    old = dict(_findings([_obs(i, metric="old metric") for i in range(5)])[0])
    old["observation_ids"] = json.dumps(["x", "y"])  # stored as JSON text, as the table holds it
    out = _findings([_obs(i, metric="new metric") for i in range(5)], [old])
    assert [r["row_id"] for r in out][:1] == [old["row_id"]] and out[0]["status"] == "disputed"


def test_a_rerun_does_not_grow_the_persisted_state(tmp_path, monkeypatch) -> None:
    _env(tmp_path, monkeypatch)
    rows = _five_metrics()
    state: dict = {}
    _apply(state, _findings(rows))
    before = dict(state)
    _apply(state, _findings(rows, list(before.values())))
    assert set(state) == set(before)
    assert _verified(state) == set(before)


def test_no_failure_point_leaves_a_stale_verified_finding_beside_its_replacement(
    tmp_path, monkeypatch
) -> None:
    _env(tmp_path, monkeypatch)
    state: dict = {}
    first = _findings([_obs(i) for i in range(5)])
    _apply(state, first)
    stale = first[0]["row_id"]
    new_rows = [_obs(20 + i, metric="gamma metric") for i in range(5)]
    writes = _findings(new_rows, list(state.values()))
    replacement_rows = [w["row_id"] for w in writes if w["row_id"] != stale]
    assert len(replacement_rows) == 1
    replacement = replacement_rows[0]
    for cut in range(len(writes) + 1):  # the write sequence fails after `cut` writes
        partial = {k: dict(v) for k, v in state.items()}
        _apply(partial, writes[:cut])
        assert not (replacement in _verified(partial) and stale in _verified(partial)), f"cut {cut}"
