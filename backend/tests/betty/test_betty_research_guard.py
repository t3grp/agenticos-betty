"""Betty research guard: privacy floor, held-name scan, evidence check, fail-closed errors.

Fixtures are synthetic. The held names below are invented; the real list is only read
from the rows file, and the tests never print it.
"""

import datetime as dt
import json
import re
from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest

from app.services import betty_research_guard as guard

HELD = ("Synthetic Alpha Ltd", "Quill Synthetic Group", "Vexa")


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


VERIFIED = ("f-1",)


def run(
    rows: Sequence[Mapping[str, object]], kind: guard.RowKind = "finding"
) -> list[guard.Review]:
    return guard.review_rows(rows, kind=kind, held_names=HELD, verified_finding_ids=VERIFIED)


# Privacy floor


def test_count_of_three_is_withheld_and_never_reaches_output() -> None:
    (review,) = run([finding(figure=0.37, n=3, claim="Demand for analysts rose 72 percent (n=3)")])

    assert review.privacy_status == "pass"
    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert review.row["figure"] is None
    assert review.row["n"] is None
    assert review.row["claim"] == guard.PLACEHOLDER
    serialized = json.dumps(review.row)
    for leaked in ("0.37", "72", "analysts", "n=3", '"n": 3'):
        assert leaked not in serialized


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


def test_held_name_in_a_label_field_blocks() -> None:
    (review,) = run([observation(metric="Synthetic Alpha Ltd postings")], kind="observation")

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_brief_blocks() -> None:
    (review,) = run([brief(summary="Synthetic Alpha Ltd hired")], kind="brief")

    assert review.privacy_rule == "held_name"


def test_name_glued_inside_a_longer_word_still_blocks_fail_closed() -> None:
    (review,) = run([finding(claim="Xsynthetic Alpha Ltdx is a glued token")])

    assert review.privacy_rule == "held_name"


def test_name_as_a_separate_word_inside_a_longer_sentence_blocks() -> None:
    (review,) = run([finding(claim="Notes: Synthetic Alpha Ltd, then more")])

    assert review.privacy_rule == "held_name"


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

COPY_ROWS: dict[str, object] = {
    "names": ["Synthetic Iota Holdings"],
    "copy": {"betty.synthetic.key": "Synthetic copy sentence that is not a name"},
}
SINGAPORE_ROWS: dict[str, object] = {
    "singapore": {
        "demand": {"accounts": [{"name": "Synthetic Beta Pte, Synthetic Epsilon Co"}]},
        "positioning": {
            "rivals": [
                {
                    "account": "Synthetic Rival Zeta",
                    "tier": "synthetic",
                    "advisory": "Synthetic Gamma Advisory (Lead), Synthetic Eta Partners",
                    "localIt": None,
                    "globalIt": "Synthetic Theta Global",
                    "price": "",
                }
            ]
        },
    }
}
DERIVED = {
    "Synthetic Iota Holdings",
    "Synthetic Beta Pte",
    "Synthetic Epsilon Co",
    "Synthetic Rival Zeta",
    "Synthetic Gamma Advisory",
    "Synthetic Eta Partners",
    "Synthetic Theta Global",
}


def write_json(path: Path, payload: object) -> Path:
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def write_sources(
    tmp_path: Path, copy: object = COPY_ROWS, singapore: object = SINGAPORE_ROWS
) -> tuple[Path, Path]:
    return write_json(tmp_path / "held.rows.json", copy), write_json(
        tmp_path / "singapore.rows.json", singapore
    )


def test_load_derives_the_same_set_as_the_frontend_helper(tmp_path: Path) -> None:
    copy_path, sg_path = write_sources(tmp_path)

    names = guard.load_held_names(copy_path, sg_path)

    assert set(names) == DERIVED
    assert "Synthetic copy sentence that is not a name" not in names


def test_both_sources_are_scanned_when_publishing(tmp_path: Path) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    rows = [
        finding(claim="Synthetic Iota Holdings appears in the copy list"),
        finding(claim="Synthetic Eta Partners appears in a rival role"),
        finding(claim="Synthetic Epsilon Co appears as a demand account"),
        finding(claim="Synthetic Rival Zeta appears as a rival account"),
        finding(claim="A clean synthetic sentence"),
    ]

    published = guard.publish_research_rows(
        rows, kind="finding", held_copy_path=copy_path, singapore_path=sg_path
    )

    assert len(published) == 1
    assert published[0]["claim"] == "A clean synthetic sentence"


def test_env_paths_redirect_the_held_list_loader(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    monkeypatch.setenv(guard.HELD_COPY_ENV, str(copy_path))
    monkeypatch.setenv(guard.HELD_SINGAPORE_ENV, str(sg_path))

    assert set(guard.load_held_names()) == DERIVED


@pytest.mark.parametrize("which", ["copy", "singapore"])
def test_missing_list_file_blocks_everything(tmp_path: Path, which: str) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    missing = tmp_path / "gone.rows.json"
    paths = {
        "copy": {"held_copy_path": missing, "singapore_path": sg_path},
        "singapore": {"held_copy_path": copy_path, "singapore_path": missing},
    }[which]

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.publish_research_rows([finding()], kind="finding", **paths)

    assert info.value.details == {"source": "gone.rows.json", "error": "FileNotFoundError"}


def test_unreadable_list_file_blocks_everything(tmp_path: Path) -> None:
    copy_path, _ = write_sources(tmp_path)
    directory = tmp_path / "a-directory.rows.json"
    directory.mkdir()

    with pytest.raises(guard.ResearchGuardError):
        guard.publish_research_rows(
            [finding()], kind="finding", held_copy_path=copy_path, singapore_path=directory
        )


@pytest.mark.parametrize(
    "singapore",
    [
        {"positioning": {"rivals": []}},
        {"singapore": {"demand": {"accounts": "not a list"}, "positioning": {"rivals": []}}},
        {"singapore": {"demand": {"accounts": [{"name": 7}]}, "positioning": {"rivals": []}}},
        {"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": [{"tier": "x"}]}}},
        {
            "singapore": {
                "demand": {"accounts": []},
                "positioning": {"rivals": [{"account": "Synthetic Rival Zeta", "advisory": 3}]},
            }
        },
    ],
)
def test_malformed_singapore_file_blocks_and_does_not_echo_names(
    tmp_path: Path, singapore: object
) -> None:
    copy_path, sg_path = write_sources(tmp_path, singapore=singapore)

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.load_held_names(copy_path, sg_path)

    assert "Synthetic" not in f"{info.value.message} {info.value.details}"


@pytest.mark.parametrize(
    "copy", [{"copy": {}}, {"names": []}, {"names": ["Synthetic Iota", 7]}, ["x"]]
)
def test_malformed_copy_file_blocks(tmp_path: Path, copy: object) -> None:
    copy_path, sg_path = write_sources(tmp_path, copy=copy)

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.load_held_names(copy_path, sg_path)

    assert "Synthetic" not in f"{info.value.message} {info.value.details}"


def test_unparseable_list_file_blocks(tmp_path: Path) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    copy_path.write_text("{not json", encoding="utf-8")

    with pytest.raises(guard.ResearchGuardError):
        guard.load_held_names(copy_path, sg_path)


def frontend_derivation() -> set[str]:
    """The frontend heldNames() set, derived independently of the guard's loader."""
    lib = guard.HELD_COPY_DEFAULT.parent
    copy = json.loads(guard.HELD_COPY_DEFAULT.read_text(encoding="utf-8"))["names"]
    sg = json.loads((lib / "account-vision-singapore.rows.json").read_text(encoding="utf-8"))
    sg = sg["singapore"]

    def split(text: str) -> list[str]:
        return [part for part in re.split(r",\s*", text) if part.strip()]

    named = [part for account in sg["demand"]["accounts"] for part in split(account["name"])]
    for rival in sg["positioning"]["rivals"]:
        named.append(rival["account"])
        for key in ("advisory", "localIt", "globalIt", "price"):
            if rival.get(key):
                named.extend(split(re.sub(r"\s*\(.*?\)", "", rival[key])))
    return {" ".join(name.split()) for name in [*copy, *named] if name.strip()}


def test_default_sources_match_the_frontend_derivation() -> None:
    assert set(guard.load_held_names()) == frontend_derivation()


# observation_ids: a list, or a JSON-encoded list (the table stores long_text)


@pytest.mark.parametrize("ids", ['["obs-1", "obs-2"]', "[1, 2]", ["obs-1", "obs-2"], [1, 2]])
def test_observation_ids_accepts_a_list_or_a_json_list(ids: object) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize(
    "ids",
    [
        '["obs-1", ',
        "obs-1",
        '"obs-1"',
        '{"id": "obs-1"}',
        "[]",
        '["", "obs-2"]',
        "[null]",
        "42",
        42,
        {"id": "obs-1"},
    ],
)
def test_observation_ids_rejects_anything_else(ids: object) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.privacy_status == "block"
    assert review.privacy_rule in {"evidence_missing", "unknown_field"}


# Privacy floor: nested counts, derived values and unknown fields


def test_nested_count_under_a_large_top_level_count_blocks_the_row() -> None:
    (review,) = run([finding(n=12, breakdown={"n": 3, "figure": 0.37})])

    assert review.privacy_rule == "unknown_field"
    assert review.row is None
    assert "0.37" not in repr(review)


def test_derived_share_and_total_do_not_survive_a_withheld_row() -> None:
    rows = [finding(n=3, figure=0.37, share=0.4, total=8)]

    assert guard.guarded_publish(rows, kind="finding", held_names=HELD) == []


def test_derived_share_is_blocked_even_when_the_count_is_large() -> None:
    (review,) = run([finding(n=12, share=0.4)])

    assert review.privacy_rule == "unknown_field"
    assert review.row is None


@pytest.mark.parametrize("field", ["pct", "percent", "numerator", "denominator", "value", "count"])
def test_derived_numeric_fields_are_blocked(field: str) -> None:
    (review,) = run([finding(n=12, **{field: 3})])

    assert review.privacy_rule == "unknown_field"


def test_unknown_field_on_a_figure_row_blocks() -> None:
    (review,) = run([observation(extra_figure=0.9)], kind="observation")

    assert review.privacy_rule == "unknown_field"


def test_list_of_nested_mappings_blocks() -> None:
    (review,) = run([finding(observation_ids=[{"n": 3}])])

    assert review.privacy_rule == "unknown_field"


def test_withheld_row_nulls_every_value_field() -> None:
    (review,) = run([observation(raw_value=0.91, n=3)], kind="observation")

    assert review.row is not None
    assert review.row["raw_value"] is None
    assert review.row["n"] is None
    assert review.row["figure_status"] == "withheld"


def test_guard_owned_fields_in_input_block() -> None:
    (review,) = run([finding(figure_status="value")])

    assert review.privacy_rule == "unknown_field"


# Free text: small counts next to count nouns


@pytest.mark.parametrize(
    "claim",
    [
        "3 people were hired",
        "Four postings were tracked",
        "1 employer reported growth",
        "two hires in the period",
        "0 vacancies remained",
        "the sample had 3 jobs",
        "3jobs were listed",
    ],
)
def test_small_count_next_to_a_count_noun_blocks_free_text(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "small_count_text"
    assert review.row is None


@pytest.mark.parametrize(
    "claim",
    [
        "5 postings were tracked",
        "Revenue grew 3 percent",
        "Fewer than 5 people were in the group",
        "Demand rose in 2026",
    ],
)
def test_text_without_a_small_count_next_to_a_noun_passes(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


def test_brief_with_a_small_count_in_its_summary_blocks() -> None:
    (review,) = run([brief(summary="Two employers hired staff this week")], kind="brief")

    assert review.privacy_rule == "small_count_text"


def test_brief_without_a_small_count_passes() -> None:
    (review,) = run([brief(summary="Demand rose 12 percent this week")], kind="brief")

    assert review.privacy_status == "pass"


# Held-name scan: normalisation and keys


@pytest.mark.parametrize(
    "text",
    [
        "Synthetic\u200bAlpha Ltd",
        "Synthetic Alpha\u00adLtd",
        "\uff33\uff59\uff4e\uff54\uff48\uff45\uff54\uff49\uff43 Alpha Ltd",
        "Synthetic.Alpha.Ltd",
        "Synthetic      Alpha   Ltd",
        "Synthetic\x07Alpha Ltd",
        "Syn thetic Alpha Ltd",
        "Synthetic\u00a0Alpha\u00a0Ltd",
        "SYNTHETIC-alpha_ltd",
    ],
)
def test_held_name_variants_block(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_key_blocks() -> None:
    (review,) = run([finding(**{"Synthetic Alpha Ltd": "x"})])

    assert review.privacy_rule == "held_name"
    assert "Synthetic Alpha" not in repr(review)


def test_held_name_in_a_key_with_zero_width_chars_blocks() -> None:
    (review,) = run([finding(**{"Quill\u200b Synthetic Group": "x"})])

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_brief_summary_with_variants_blocks() -> None:
    (review,) = run([brief(summary="Quill\u200bSynthetic.Group hired")], kind="brief")

    assert review.privacy_rule == "held_name"


# Withheld rows: free text is replaced, and small counts in text are scanned on the rest


def test_withheld_row_nulls_every_free_text_field() -> None:
    (review,) = run(
        [
            observation(
                n=3,
                raw_value=0.9,
                metric="Synthetic postings in the sample",
                country="Synthetic Land",
                source_group="Synthetic group",
            )
        ],
        kind="observation",
    )

    assert review.row is not None
    assert review.row["metric"] == guard.PLACEHOLDER
    assert review.row["country"] == guard.PLACEHOLDER
    assert review.row["source_group"] == guard.PLACEHOLDER
    assert review.row["raw_value"] is None
    assert "Synthetic postings" not in json.dumps(review.row)


def test_withheld_finding_check_note_is_replaced() -> None:
    (review,) = run([finding(n=3, check_note="Three employers confirmed the figure")])

    assert review.row is not None
    assert review.row["check_note"] == guard.PLACEHOLDER


def test_small_count_in_free_text_of_a_counted_row_blocks() -> None:
    (review,) = run([finding(n=12, check_note="Three employers confirmed the figure")])

    assert review.privacy_rule == "small_count_text"


def test_small_count_in_a_counted_observation_metric_blocks() -> None:
    (review,) = run([observation(metric="3 postings in the sample")], kind="observation")

    assert review.privacy_rule == "small_count_text"


def test_withheld_row_still_scans_its_evidence_text() -> None:
    (review,) = run([observation(n=3, binding_key="three jobs listed")], kind="observation")

    assert review.privacy_rule == "small_count_text"


def test_counted_row_scans_its_evidence_text() -> None:
    (review,) = run([observation(n=12, binding_key="synthetic 3 jobs")], kind="observation")

    assert review.privacy_rule == "small_count_text"


def test_small_count_in_an_observation_id_blocks() -> None:
    (review,) = run([finding(observation_ids=["obs 3 jobs"])])

    assert review.privacy_rule == "small_count_text"


def test_small_count_in_a_json_encoded_observation_id_blocks() -> None:
    (review,) = run([finding(observation_ids='["obs-3 jobs"]')])

    assert review.privacy_rule == "small_count_text"


# Free text: heuristic backstop, prefers over-blocking


@pytest.mark.parametrize(
    "claim",
    [
        "3 employees were surveyed",
        "only 2 firms replied",
        "three candidates were shortlisted",
        "a single employer reported growth",
        "none of the employers hired",
        "03 employers were listed",
        "0004 firms replied",
        "٣ employers were listed",
        "१ firms replied",
        "a couple of organisations were tracked",
        "a handful of cases were reviewed",
        "a pair of businesses were tracked",
        "Few teams were surveyed",
        "Three reports from the survey showed the number of postings grew",
        "The count was 3",
        "Demand rose 72 percent (n=3)",
    ],
)
def test_small_number_and_count_noun_in_one_sentence_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "small_count_text"
    assert review.row is None


@pytest.mark.parametrize(
    "claim",
    [
        "Employers rose 12 percent. Three items were checked.",
        "Revenue grew 3 percent",
        "5 postings were tracked",
        "Demand rose in 2026",
    ],
)
def test_small_numbers_without_a_count_noun_in_the_sentence_pass(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


def test_brief_small_count_is_blocked_with_any_script_digit() -> None:
    (review,) = run([brief(summary="٣ employers hired staff")], kind="brief")

    assert review.privacy_rule == "small_count_text"


# Held names: combining marks, plurals, possessives, spaced-out and punctuated forms


@pytest.mark.parametrize(
    "text",
    [
        "Synthétic Alpha Ltd",
        "Synthetic Alpha Ltd́",
        "Synthetic Alpha Ltds",
        "Synthetic Alpha Ltd's",
        "Quill Synthetic Groups",
        "S y n t h e t i c Alpha Ltd",
        "Synthetic/Alpha/Ltd",
        "V.e.x.a Corp",
        "VEXAS",
    ],
)
def test_held_name_with_marks_plurals_or_spacing_blocks(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


def test_spaced_match_over_blocks_a_word_that_contains_a_four_letter_name() -> None:
    (review,) = run([finding(claim="The vexation of the sample grew")])

    assert review.privacy_rule == "held_name"


def test_timestamp_that_is_not_a_string_or_datetime_is_rejected() -> None:
    (review,) = run([finding(retrieved_at=1700000000, exported_at=None)])

    assert review.privacy_rule == "evidence_missing"


def test_datetime_timestamp_is_accepted() -> None:
    stamp = dt.datetime(2026, 11, 29, 5, 30, tzinfo=dt.UTC)
    (review,) = run([finding(retrieved_at=stamp)])

    assert review.privacy_status == "pass"


def test_status_outside_its_enum_is_blocked_without_a_crash() -> None:
    (review,) = run([finding(status=["draft"])])

    assert review.privacy_rule == "unknown_field"


def test_brief_finding_ids_must_be_a_list() -> None:
    (review,) = run([brief(finding_ids="f-1")], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_an_unverified_finding_blocks() -> None:
    (review,) = run([brief(finding_ids=["f-9"])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_with_an_empty_finding_list_blocks() -> None:
    (review,) = run([brief(finding_ids=[])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_only_verified_findings_passes() -> None:
    (review,) = run([brief(finding_ids=["f-1"])], kind="brief")

    assert review.privacy_status == "pass"


def test_brief_without_the_batch_verified_set_raises() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([brief()], kind="brief", held_names=HELD)


def test_publish_research_rows_requires_verified_ids_for_briefs(tmp_path: Path) -> None:
    copy_path, sg_path = write_sources(tmp_path)

    with pytest.raises(guard.ResearchGuardError):
        guard.publish_research_rows(
            [brief()], kind="brief", held_copy_path=copy_path, singapore_path=sg_path
        )
