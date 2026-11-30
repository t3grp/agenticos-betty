"""Betty research guard: privacy floor, held-name scan, evidence check, fail-closed errors.

Fixtures are synthetic. The held names below are invented; the real list is only read
from the rows file, and the tests never print it.
"""

import json
from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest

from app.services import betty_research_guard as guard

HELD = ("Synthetic Alpha Ltd", "Quill Synthetic Group")


def observation(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": "a" * 64,
        "country": "SG",
        "metric": "synthetic postings",
        "raw_value": 0.42,
        "n": 12,
    }
    row.update(overrides)
    return row


def finding(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "claim": "Synthetic demand rose in the sample",
        "figure": 0.42,
        "n": 12,
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": "b" * 64,
        "observation_ids": ["obs-1", "obs-2"],
    }
    row.update(overrides)
    return row


def brief(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {"summary": "Synthetic brief text", "finding_ids": ["f-1"]}
    row.update(overrides)
    return row


def run(
    rows: Sequence[Mapping[str, object]], kind: guard.RowKind = "finding"
) -> list[guard.Review]:
    return guard.review_rows(rows, kind=kind, held_names=HELD)


# Privacy floor


def test_count_of_three_is_withheld_and_never_reaches_output() -> None:
    (review,) = run([finding(figure=0.37, n=3)])

    assert review.privacy_status == "pass"
    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert review.row["figure"] is None
    assert review.row["n"] is None
    serialized = json.dumps(review.row)
    assert "0.37" not in serialized
    assert '"n": 3' not in serialized


def test_observation_under_floor_drops_its_raw_value() -> None:
    (review,) = run([observation(raw_value=0.91, n=4)], kind="observation")

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert review.row["raw_value"] is None
    assert "0.91" not in json.dumps(review.row)


def test_count_at_the_floor_is_shown() -> None:
    (review,) = run([finding(figure=0.42, n=5)])

    assert review.row is not None
    assert review.row["figure_status"] == "value"
    assert review.row["figure"] == 0.42
    assert review.row["n"] == 5


def test_count_missing_or_not_an_integer_blocks() -> None:
    for bad in (None, "7", True, -1, 2.5):
        (review,) = run([finding(n=bad)])
        assert review.privacy_status == "block", bad
        assert review.privacy_rule == "count_missing"
        assert review.row is None


# Held-name scan


def test_held_name_in_claim_blocks_and_is_not_echoed() -> None:
    (review,) = run([finding(claim="Synthetic Alpha Ltd led the sample")])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "held_name"
    assert review.row is None
    assert "Synthetic Alpha" not in repr(review)


def test_held_name_match_ignores_case() -> None:
    (review,) = run([finding(claim="quill SYNTHETIC group in the table")])

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_nested_label_field_blocks() -> None:
    (review,) = run(
        [observation(labels={"employer": ["Synthetic Alpha Ltd"]})],
        kind="observation",
    )

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_brief_blocks() -> None:
    (review,) = run([brief(summary="Synthetic Alpha Ltd hired")], kind="brief")

    assert review.privacy_rule == "held_name"


def test_name_inside_a_longer_word_does_not_match() -> None:
    (review,) = run([finding(claim="Xsynthetic Alpha Ltdx is a different token")])

    assert review.privacy_status == "pass"


def test_held_name_is_matched_across_whitespace_runs() -> None:
    (review,) = run([finding(claim="Quill\n   Synthetic   Group appears")])

    assert review.privacy_rule == "held_name"


# Evidence check


@pytest.mark.parametrize(
    "missing",
    [
        ("source_url", "binding_key"),
        ("retrieved_at", "exported_at"),
        ("content_sha256", "checksum_sha256"),
    ],
)
def test_missing_evidence_group_rejects_a_finding(missing: tuple[str, str]) -> None:
    row = finding()
    for field in missing:
        row.pop(field, None)

    (review,) = run([row])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "evidence_missing"


def test_either_alternative_of_an_evidence_group_is_enough() -> None:
    row = finding()
    row.pop("source_url")
    row["binding_key"] = "synthetic-binding"
    row.pop("retrieved_at")
    row["exported_at"] = "2026-11-29T05:30:00Z"
    row.pop("content_sha256")
    row["checksum_sha256"] = "c" * 64

    (review,) = run([row])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("ids", [None, [], [""], "obs-1", [None]])
def test_finding_without_observation_ids_rejects(ids: object) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.privacy_rule == "evidence_missing"


def test_observation_needs_source_evidence_but_no_observation_ids() -> None:
    (review,) = run([observation()], kind="observation")

    assert review.privacy_status == "pass"


def test_brief_is_not_evidence_checked() -> None:
    (review,) = run([brief()], kind="brief")

    assert review.privacy_status == "pass"
    assert review.row == brief()


# Publish gate and fail-closed errors


def test_guarded_publish_keeps_only_passing_rows() -> None:
    rows = [
        finding(n=3),
        finding(claim="Synthetic Alpha Ltd led the sample"),
        finding(content_sha256=None, checksum_sha256=None),
        finding(),
    ]

    published = guard.guarded_publish(rows, kind="finding", held_names=HELD)

    assert len(published) == 2
    assert published[0]["figure_status"] == "withheld"
    assert published[1]["figure_status"] == "value"


def test_empty_held_list_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([finding()], kind="finding", held_names=[])


def test_blank_held_name_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish([finding()], kind="finding", held_names=["Synthetic Alpha Ltd", " "])


def test_error_means_nothing_publishes(tmp_path: Path) -> None:
    missing = tmp_path / "does-not-exist.rows.json"
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish(
            [finding()], kind="finding", held_names=guard.load_held_names(missing)
        )


def test_a_row_that_is_not_a_mapping_raises_nothing_published() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish(["not a row"], kind="finding", held_names=HELD)  # type: ignore[list-item]


# Held-name source


def write_rows(path: Path, payload: object) -> Path:
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def test_loads_names_key_from_rows_file(tmp_path: Path) -> None:
    path = write_rows(tmp_path / "held.rows.json", {"names": list(HELD), "copy": {}})

    assert guard.load_held_names(path) == HELD


@pytest.mark.parametrize(
    "payload",
    [{"copy": {}}, {"names": []}, {"names": ["Synthetic Alpha Ltd", 7]}, ["Synthetic Alpha Ltd"]],
)
def test_malformed_rows_file_fails_closed_without_echoing_content(
    tmp_path: Path, payload: object
) -> None:
    path = write_rows(tmp_path / "held.rows.json", payload)

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.load_held_names(path)

    assert "Synthetic Alpha" not in str(info.value.details)
    assert "Synthetic Alpha" not in info.value.message


def test_unparseable_rows_file_fails_closed(tmp_path: Path) -> None:
    path = tmp_path / "held.rows.json"
    path.write_text("{not json", encoding="utf-8")

    with pytest.raises(guard.ResearchGuardError):
        guard.load_held_names(path)


def test_env_override_points_the_default_at_another_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write_rows(tmp_path / "override.rows.json", {"names": ["Synthetic Override Co"]})
    monkeypatch.setenv(guard.HELD_NAMES_ENV, str(path))

    assert guard.load_held_names() == ("Synthetic Override Co",)


def test_default_source_is_the_frontend_rows_file() -> None:
    names = guard.load_held_names()

    assert names
    assert all(isinstance(name, str) and name.strip() for name in names)
