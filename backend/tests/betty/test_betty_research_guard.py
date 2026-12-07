"""Betty research guard: withheld minimality, quantity rule, strict formats, held names, fail closed.

Fixtures are synthetic. The held names below are invented; the real list is only read from
the rows files, and the tests never print it.
"""

import datetime as dt
import hashlib
import json
import math
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

from app.services import betty_research_guard as guard

HELD = ("Synthetic Alpha Ltd", "Quill Synthetic Group", "Vexa", "Zyx")
HOSTS = ("example.test",)
SHA = "a" * 64
OPAQUE_A = "0123456789abcdef0123456789abcdef"
OPAQUE_B = "fedcba9876543210fedcba9876543210"
ROW_OBS = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
ROW_FND = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
ROW_BRIEF = "cccccccccccccccccccccccccccccccc"
FINDINGS: dict[str, Mapping[str, object]] = {
    ROW_FND: {"status": "verified", "privacy_status": "pass", "figure_status": "value"}
}
WITHHELD_KEYS = {
    "row_id", "figure_status", "withheld_reason", "status", "check_status", "retrieved_at",
    "exported_at", "content_sha256", "checksum_sha256", "observation_ids", "privacy_status",
}  # fmt: skip


def observation(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": ROW_OBS,
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": SHA,
        "country": "SG",
        "metric": "synthetic postings",
        "raw_value": 12,
        "n": 12,
        "unit": "currency",
    }
    row.update(overrides)
    return row


def finding(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": ROW_FND,
        "claim": "Synthetic demand rose in the sample",
        "figure": 12,
        "n": 12,
        "unit": "currency",
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": "b" * 64,
        "observation_ids": [OPAQUE_A, OPAQUE_B],
    }
    row.update(overrides)
    return row


def brief(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": ROW_BRIEF,
        "summary": "Synthetic brief text",
        "finding_ids": [ROW_FND],
    }
    row.update(overrides)
    return row


def run(
    rows: Sequence[Mapping[str, object]],
    kind: str = "finding",
    findings: Mapping[str, Mapping[str, object]] = FINDINGS,
    held: Sequence[str] = HELD,
) -> list[guard.Review]:
    return guard.review_rows(
        rows,  # type: ignore[arg-type]
        kind=kind,  # type: ignore[arg-type]
        held_names=held,
        findings_by_id=findings,  # type: ignore[arg-type]
        source_hosts=HOSTS,
    )


def published(
    rows: Sequence[Mapping[str, object]], kind: str = "finding"
) -> list[dict[str, object]]:
    return guard.guarded_publish(
        rows,  # type: ignore[arg-type]
        kind=kind,  # type: ignore[arg-type]
        held_names=HELD,
        findings_by_id=FINDINGS,  # type: ignore[arg-type]
        source_hosts=HOSTS,
    )


# Withheld rows publish a minimal set, and nothing of the figure survives


def test_count_of_three_is_withheld_and_never_reaches_output() -> None:
    (review,) = run([finding(figure=0.37, n=3, claim="Demand for analysts rose 72 percent (n=3)")])

    assert review.privacy_status == "pass"
    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert review.row["withheld_reason"] == "small_count"
    assert set(review.row) <= WITHHELD_KEYS
    serialized = json.dumps(review.row)
    for leaked in ("0.37", "72", "analysts", "n=3", '"n": 3', "claim"):
        assert leaked not in serialized


def test_withheld_row_drops_free_text_and_source_fields() -> None:
    (review,) = run(
        [observation(n=3, metric="Synthetic postings", binding_key="SG:synthetic_board")],
        kind="observation",
    )

    assert review.row is not None
    assert set(review.row) <= WITHHELD_KEYS
    assert "metric" not in review.row
    assert "binding_key" not in review.row
    assert "source_url" not in review.row


@pytest.mark.parametrize(
    "overrides",
    [
        {"binding_key": "SG:employers_fiftytwo_share"},
        {"source_url": "https://example.test/employers/72"},
        {"source_url": "https://example.test:72/x"},
    ],
)
def test_withheld_row_evidence_is_validated_before_it_is_dropped(
    overrides: dict[str, object],
) -> None:
    (review,) = run([observation(n=3, **overrides)], kind="observation")

    assert review.privacy_rule == "strict_format"
    assert review.row is None


def test_withheld_row_with_a_word_like_id_blocks() -> None:
    (review,) = run([finding(n=3, observation_ids=["fifty_0123456789abcdef"])])

    assert review.privacy_rule == "strict_format"


def test_withheld_row_with_a_word_like_row_id_blocks() -> None:
    (review,) = run([finding(n=3, row_id="fifty_0123456789abcdef")])

    assert review.privacy_rule == "strict_format"


def test_row_without_an_opaque_row_id_blocks() -> None:
    row = finding()
    del row["row_id"]
    (review,) = run([row])

    assert review.privacy_rule == "strict_format"


def test_output_rows_carry_privacy_status_pass_for_findings_and_not_observations() -> None:
    (out,) = published([finding()])
    (obs,) = guard.guarded_publish(
        [observation()], kind="observation", held_names=HELD, source_hosts=HOSTS
    )

    assert out["privacy_status"] == "pass"
    assert "privacy_status" not in obs


# Non-withheld rows: URL and identifier rules


@pytest.mark.parametrize(
    "url",
    [
        "http://example.test/x",
        "https://example.test:8443/x",
        "https://user@example.test/x",
        "https://user:pw@example.test/x",
        "https://other.example/x",
        "file:///etc/passwd",
        "https://example.test/employers-72-percent",
    ],
)
def test_counted_row_url_must_be_https_allowlisted_portless_and_plain(url: str) -> None:
    (review,) = run([finding(source_url=url)])

    assert review.privacy_rule == "strict_format"


def test_counted_row_with_a_numeral_in_the_path_blocks() -> None:
    (review,) = run([finding(source_url="https://example.test/2026/jobs/12345")])

    assert review.privacy_rule == "strict_format"


def test_binding_key_with_a_spelled_number_blocks_on_a_counted_row() -> None:
    (review,) = run(
        [observation(binding_key="SG:employers_fiftytwo_share", source_url=None)],
        kind="observation",
    )

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize(
    "ids",
    [["fifty_0123456789abcdef"], ["employers_72_percent"], ["obs-1"], "obs_1"],
)
def test_observation_ids_must_be_hex_or_uuid(ids: object) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.privacy_rule in {"strict_format", "evidence_missing"}


def test_uuid_observation_ids_pass() -> None:
    (review,) = run([finding(observation_ids=["123e4567-e89b-42d3-a456-426614174000"])])

    assert review.privacy_status == "pass"


# Rule 1: free text carries no quantity at all


@pytest.mark.parametrize(
    "claim",
    [
        "2,340 job postings",
        "2026-11-01 postings were listed",
        "Q1 2027 job postings",
        "Sample n = 412 employers",
        "3 employees were surveyed",
        "Demand rose 12% in the sample",
        "Demand rose 72 percent",
        "Demand rose 12 per cent",
        "Series IV hiring",
        "Half of the firms hired",
        "Several firms hired",
        "A dozen employers hired",
        "A hundred postings were listed",
        "fourteen postings were listed",
        "three candidates were shortlisted",
        "a single employer reported growth",
        "none of the employers hired",
        "a couple of organisations were tracked",
        "a pair of businesses were tracked",
        "a handful of cases were reviewed",
        "The quarter was quiet",
        "A third of the firms hired",
        "Two thirds of the firms hired",
        "A quarter of the firms hired",
        "An eighth of the sample hired",
        "A score of employers hired",
        "A myriad of postings appeared",
        "A gross of pens was ordered",
        "The rate rose thrice in the period",
        "The rate quadrupled in the sample",
        "The rate quintupled in the sample",
        "The rate sextupled in the sample",
        "The spread widened by 25 basis points",
        "The spread widened by 25 bps",
        "The spread widened by basis points",
        "The fund sat in the top quartile",
        "Lending hit a new decile",
        "It landed on the seventh and eighth floors",
        "The count was IIII in the first sheet",
        "Series xv was discussed",
        "Series xvii was discussed",
        "Double the hires in the period",
        "The rate doubled in the sample",
        "The rate tripled in the sample",
        "A twofold rise was recorded",
        "A tenfold increase was recorded",
        "Numerous firms joined",
        "A tiny share of firms joined",
        "II hiring waves",
        "Series IV hiring",
        "Demand grew \u066a",
        "Demand grew \u2030",
        "Demand grew \uff05",
        "\u0663 employers were listed",
        "\u2169 employers were listed",
        "\u00bd of the firms hired",
    ],
)
def test_any_quantity_in_free_text_blocks_the_row(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "quantity_in_text"
    assert review.row is None


@pytest.mark.parametrize(
    "claim",
    [
        "Synthetic demand rose in the sample",
        "Demand grew steadily this period",
        "Civil society and civic groups",
        "More firms joined the programme",
        "Only the sector moved",
        "No change was seen in the sector",
        "I think demand rose",
        "Phase I of the review",
        "The quarterly review was held",
    ],
)
def test_text_without_any_quantity_passes(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


def test_brief_summary_follows_the_same_rule() -> None:
    (review,) = run([brief(summary="Demand rose 12 percent this week")], kind="brief")

    assert review.privacy_rule == "quantity_in_text"


def test_figures_are_allowed_in_structured_fields() -> None:
    (review,) = run(
        [finding(figure=2340, n=2340, period_start="2027-01-01", period_end="2027-03-31")]
    )

    assert review.privacy_status == "pass"


def test_quarter_text_in_a_period_field_is_a_strict_format_error() -> None:
    (review,) = run([finding(period_start="Q1 2027")])

    assert review.privacy_rule == "strict_format"


def test_observation_as_of_month_is_strict() -> None:
    (ok,) = run([observation(as_of_month="2026-11")], kind="observation")
    (bad,) = run([observation(as_of_month="2026-11-01")], kind="observation")

    assert ok.privacy_status == "pass"
    assert bad.privacy_rule == "strict_format"


# Strict formats


@pytest.mark.parametrize(
    "overrides",
    [
        {"binding_key": "SG:employers_percent_share", "source_url": None},
        {"binding_key": "employers-72-percent-share", "source_url": None},
        {"binding_key": "SG:employers_72", "source_url": None},
        {"content_sha256": "employers"},
        {"content_sha256": "A" * 64},
        {"retrieved_at": 1700000000},
        {"retrieved_at": "2026-11-29"},
        {"retrieved_at": "\uff12\uff10\uff12\uff16-11-29T05:30:00Z"},
        {"retrieved_at": "1800-01-01T00:00:00Z"},
        {"retrieved_at": dt.datetime(2026, 11, 29, 5, 30, tzinfo=dt.UTC)},
        {"retrieved_at": "2026-11-29T05:30:00.000Z"},
        {"retrieved_at": "2026-11-29T05:30:00.5Z"},
        {"retrieved_at": "2026-11-29T05:30:00+00:00"},
        {"retrieved_at": "2026-11-29T05:30:00+08:00"},
        {"retrieved_at": "2026-11-29 05:30:00Z"},
        {"retrieved_at": "2026-02-30T05:30:00Z"},
        {"retrieved_at": "2019-11-29T05:30:00Z"},
        {"retrieved_at": "2036-11-29T05:30:00Z"},
        {"exported_at": "2026-11-29T05:30:00.123456Z"},
        {"country": "singapore"},
        {"raw_value": "0.42"},
        {"raw_value": True},
        {"raw_value": math.nan},
    ],
)
def test_strict_field_that_does_not_match_blocks(overrides: dict[str, object]) -> None:
    (review,) = run([observation(**overrides)], kind="observation")

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize(
    "overrides",
    [
        {"binding_key": "SG:synthetic_board", "source_url": None},
        {"raw_value": 0.0},
    ],
)
def test_strict_field_that_matches_passes(overrides: dict[str, object]) -> None:
    (review,) = run([observation(**overrides)], kind="observation")

    assert review.privacy_status == "pass"


def test_observation_ids_as_a_json_string_list_pass_and_malformed_json_blocks() -> None:
    (ok,) = run([finding(observation_ids=f'["{OPAQUE_A}", "{OPAQUE_B}"]')])
    (bad,) = run([finding(observation_ids=f'["{OPAQUE_A}", ')])

    assert ok.privacy_status == "pass"
    assert bad.privacy_rule in {"evidence_missing", "strict_format"}


def test_published_is_a_brief_status_only() -> None:
    (finding_review,) = run([finding(status="published")])
    (brief_review,) = run([brief(status="published")], kind="brief")

    assert finding_review.privacy_rule == "strict_format"
    assert brief_review.privacy_status == "pass"


def test_enum_value_that_is_a_list_blocks_without_a_crash() -> None:
    (review,) = run([finding(status=["draft"])])

    assert review.privacy_rule == "unknown_field"


# Mixed scripts and confusables


@pytest.mark.parametrize(
    "claim",
    [
        "Synthe\u0442ic demand rose",
        "Demand \u03b1nalysts rose",
        "Synthetic Alpha Ltd with \u0410lpha",
    ],
)
def test_token_mixing_latin_with_cyrillic_or_greek_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "non_latin_text"


def test_pure_cyrillic_lookalike_of_a_held_name_blocks() -> None:
    (review,) = run([finding(claim="\u0475\u0435\u0445\u0430 notes")])

    assert review.privacy_rule == "non_latin_text"


def test_pure_cyrillic_text_without_a_held_name_blocks_as_non_latin() -> None:
    (review,) = run([finding(claim="\u041f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440")])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "non_latin_text"


# Held names: normalisation, plurals, spacing, keys


@pytest.mark.parametrize(
    "text",
    [
        "Synthetic Alpha Ltd",
        "Synthe\u0301tic Alpha Ltd",
        "Synthetic Alpha Ltd\u0301",
        "Synthetic Alpha Ltds",
        "Synthetic Alpha Ltd's",
        "Quill Synthetic Groups",
        "Synthetic/Alpha/Ltd",
        "VEXAS",
        "Synthetic\u200bAlpha Ltd",
        "Synthetic\x07Alpha Ltd",
        "Synthetic\u00a0Alpha\u00a0Ltd",
        "Synthetic.Alpha.Ltd",
    ],
)
def test_held_name_variants_block(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


@pytest.mark.parametrize(
    "text",
    [
        "S y n t h e t i c Alpha Ltd",
        "Syn thetic Alpha Ltd",
        "Syn.thetic.Alpha.Ltd.",
        "V.e.x.a Corp",
        "Z.y.x Holdings",
        "Z y x Holdings",
    ],
)
def test_spaced_out_or_punctuated_name_blocks(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


@pytest.mark.parametrize(
    "filler",
    [
        "\u3164", "\u115f", "\u1160", "\uffa0", "\u0640", "\u180e",
        "\u200b", "\u200c", "\u200d", "\u2060", "\ufeff", "\u00ad", "\u0007",
    ],
)  # fmt: skip
def test_filler_and_ignorable_characters_do_not_hide_a_held_name(
    filler: str, tmp_path: Path
) -> None:
    copy_path, sg_path = write_sources(tmp_path, copy={"names": ["Synthetic Alpha Ltd"]})
    rows = [
        finding(claim=f"Synthe{filler}tic Alpha Ltd"),
        finding(claim=f"Synthetic{filler}Alpha Ltd"),
    ]

    result = guard.review_rows(
        rows,  # type: ignore[arg-type]
        kind="finding",
        held_names=guard.load_held_names(copy_path, sg_path),
        findings_by_id=FINDINGS,  # type: ignore[arg-type]
        source_hosts=HOSTS,
    )

    # A non-Latin filler inside a Latin token is blocked as mixed script, before the name scan.
    assert [r.privacy_rule for r in result] == [result[0].privacy_rule, result[1].privacy_rule]
    assert all(r.privacy_rule in {"held_name", "mixed_script", "non_latin_text"} for r in result)
    assert all(r.privacy_status == "block" for r in result)


def test_held_name_in_a_key_blocks() -> None:
    (review,) = run([finding(**{"Synthetic Alpha Ltd": "x"})])

    assert review.privacy_rule == "held_name"
    assert "Synthetic Alpha" not in repr(review)


def test_held_name_in_a_brief_summary_blocks() -> None:
    (review,) = run([brief(summary="Quill\u200bSynthetic.Group hired")], kind="brief")

    assert review.privacy_rule == "held_name"


def test_a_word_that_contains_a_four_letter_name_blocks_as_documented() -> None:
    # Documented false positive: "vexation" holds the four-letter name "Vexa" glued to
    # four more letters, which is within the glued-name allowance.
    (review,) = run([finding(claim="The vexation of the sample grew")])

    assert review.privacy_rule == "held_name"


def test_short_name_inside_a_long_word_passes() -> None:
    (review,) = run([finding(claim="xxvexaxxxxxxx")])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("text", ["ZyxCorp", "Zyxaaaaa"])
def test_three_letter_name_is_whole_token_only(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("text", ["Vexaz", "Vexas"])
def test_four_letter_name_glued_with_one_letter_blocks(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


def test_words_that_concatenate_to_a_name_pass_when_spacing_is_not_inserted() -> None:
    (review,) = run([finding(claim="smart geese flocked")], held=(*HELD, "Art Geese"))

    assert review.privacy_status == "pass"


# Shape, evidence and counts


def test_nested_count_under_a_large_top_level_count_blocks_the_row() -> None:
    (review,) = run([finding(n=12, breakdown={"n": 3, "figure": 0.37})])

    assert review.privacy_rule == "unknown_field"
    assert review.row is None
    assert "0.37" not in repr(review)


@pytest.mark.parametrize(
    "field", ["share", "total", "pct", "percent", "numerator", "denominator", "value", "count"]
)
def test_derived_fields_are_blocked(field: str) -> None:
    (review,) = run([finding(n=12, **{field: 3})])

    assert review.privacy_rule == "unknown_field"


def test_guard_owned_fields_in_input_block() -> None:
    (review,) = run([finding(figure_status="value")])

    assert review.privacy_rule == "unknown_field"


def test_missing_evidence_rejects() -> None:
    (review,) = run([finding(content_sha256=None, checksum_sha256=None)])

    assert review.privacy_rule == "evidence_missing"


def test_finding_without_observation_ids_rejects() -> None:
    (review,) = run([finding(observation_ids=[])])

    assert review.privacy_rule == "evidence_missing"


# Briefs


def test_brief_finding_ids_must_be_a_list() -> None:
    (review,) = run([brief(finding_ids=ROW_FND)], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_an_unknown_finding_blocks() -> None:
    (review,) = run([brief(finding_ids=["dddddddddddddddddddddddddddddddd"])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_a_withheld_finding_blocks() -> None:
    withheld = {
        ROW_FND: {"status": "verified", "privacy_status": "pass", "figure_status": "withheld"}
    }
    (review,) = run([brief()], kind="brief", findings=withheld)

    assert review.privacy_rule == "withheld_finding"


@pytest.mark.parametrize(
    "state",
    [
        {"status": "draft", "privacy_status": "pass", "figure_status": "value"},
        {"status": "verified", "privacy_status": "block", "figure_status": "value"},
        {"status": "verified", "privacy_status": "pass", "figure_status": None},
    ],
)
def test_brief_citing_a_finding_that_is_not_verified_and_passing_blocks(
    state: dict[str, object],
) -> None:
    (review,) = run([brief()], kind="brief", findings={ROW_FND: state})

    assert review.privacy_rule == "unverified_finding"


def test_brief_with_an_empty_finding_list_blocks() -> None:
    (review,) = run([brief(finding_ids=[])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_only_verified_passing_findings_passes() -> None:
    (review,) = run([brief()], kind="brief")

    assert review.privacy_status == "pass"


def test_brief_without_the_batch_findings_raises() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([brief()], kind="brief", held_names=HELD, source_hosts=HOSTS)  # type: ignore[arg-type]


# Fail closed: every exception at the public entry points


def test_unknown_row_kind_raises_a_guard_error() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([finding()], kind="bogus", held_names=HELD)  # type: ignore[arg-type]


def test_deeply_nested_row_raises_a_guard_error() -> None:
    deep: dict[str, object] = {}
    for _ in range(5000):
        deep = {"x": deep}
    row = finding()
    row["extra"] = deep

    with pytest.raises(guard.ResearchGuardError):
        run([row])


def test_huge_integer_blocks_its_row() -> None:
    (review,) = run([finding(figure=10**400)])

    assert review.privacy_status == "block"


def test_empty_held_list_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([finding()], kind="finding", held_names=[], source_hosts=HOSTS)  # type: ignore[arg-type]


def test_blank_held_name_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish(
            [finding()],
            kind="finding",
            held_names=["Synthetic Alpha Ltd", " "],
            source_hosts=HOSTS,  # type: ignore[arg-type]
        )


def test_a_row_that_is_not_a_mapping_raises_nothing_published() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish(["not a row"], kind="finding", held_names=HELD)  # type: ignore[list-item]


def test_guarded_publish_keeps_only_passing_rows() -> None:
    rows = [
        finding(n=3),
        finding(claim="Synthetic Alpha Ltd led the sample"),
        finding(content_sha256=None, checksum_sha256=None),
        finding(),
    ]

    result = published(rows)

    assert len(result) == 2
    assert result[0]["figure_status"] == "withheld"
    assert result[1]["figure_status"] == "value"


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

    result = guard.publish_research_rows(
        rows,  # type: ignore[arg-type]
        kind="finding",
        findings_by_id=FINDINGS,  # type: ignore[arg-type]
        source_hosts=HOSTS,
        held_copy_path=copy_path,
        singapore_path=sg_path,
    )

    assert len(result) == 1
    assert result[0]["claim"] == "A clean synthetic sentence"


def test_env_paths_redirect_the_held_list_loader(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    monkeypatch.setenv(guard.HELD_COPY_ENV, str(copy_path))
    monkeypatch.setenv(guard.HELD_SINGAPORE_ENV, str(sg_path))

    assert set(guard.load_held_names()) == DERIVED


def test_source_hosts_come_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.SOURCE_HOSTS_ENV, "example.test, other.example")

    assert guard.configured_source_hosts() == ("example.test", "other.example")


@pytest.mark.parametrize("which", ["copy", "singapore"])
def test_missing_list_file_blocks_everything(tmp_path: Path, which: str) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    missing = tmp_path / "gone.rows.json"
    paths = {
        "copy": {"held_copy_path": missing, "singapore_path": sg_path},
        "singapore": {"held_copy_path": copy_path, "singapore_path": missing},
    }[which]

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.publish_research_rows([finding()], kind="finding", findings_by_id=FINDINGS, **paths)  # type: ignore[arg-type]

    assert info.value.details == {"source": "gone.rows.json", "error": "FileNotFoundError"}


def test_unreadable_list_file_blocks_everything(tmp_path: Path) -> None:
    copy_path, _ = write_sources(tmp_path)
    directory = tmp_path / "a-directory.rows.json"
    directory.mkdir()

    with pytest.raises(guard.ResearchGuardError):
        guard.publish_research_rows(
            [finding()],  # type: ignore[arg-type]
            kind="finding",
            findings_by_id=FINDINGS,  # type: ignore[arg-type]
            held_copy_path=copy_path,
            singapore_path=directory,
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
    sg = json.loads((lib / "account-vision-singapore.rows.json").read_text(encoding="utf-8"))[
        "singapore"
    ]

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


# Guard and table enums stay identical


def test_guard_enums_match_the_table_script() -> None:
    import importlib.util
    import sys

    script = Path(__file__).resolve().parents[3] / "scripts" / "betty" / "create_research_tables.py"
    spec = importlib.util.spec_from_file_location("create_research_tables", script)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    options: dict[str, Any] = {
        t.name.rsplit("_", 1)[-1]: {c.label: c.options for c in t.columns if c.options}
        for t in module.TABLES
    }

    assert set(options["findings"]["status"]) == guard.FINDING_STATUS
    assert set(options["findings"]["check_status"]) == guard.CHECK_STATUS
    assert set(options["briefs"]["status"]) == guard.BRIEF_STATUS
    assert set(options["findings"]["figure_status"]) == set(guard.FIGURE_STATUS)
    assert set(options["findings"]["privacy_status"]) == set(guard.PRIVACY_STATUS)
    assert set(options["observations"]["withheld_reason"]) == set(guard.WITHHELD_REASONS)
    assert set(options["findings"]["withheld_reason"]) == set(guard.WITHHELD_REASONS)
    assert "privacy_rule" not in options["findings"]
    assert set(options["observations"]["unit"]) == set(guard.UNIT_VALUES)
    assert set(options["findings"]["unit"]) == set(guard.UNIT_VALUES)


# Review 5: narrow channels closed structurally


@pytest.mark.parametrize(
    "url",
    [
        "https://example.test/employers/72",
        "https://example.test/synthetic-source?share=72",
        "https://example.test/synthetic-source#72",
        "https://example.test/synthetic-source?",
        "https://example.test/synthetic-source#",
        "https://example.test/\uff17\uff12/source",
        "https://example.test/%37%32/source",
        "https://example.test/synthetic;param=1/source",
        "https://example.test/Synthetic-Source",
        "https://example.test/synthetic_source",
        "https://example.test/synthetic-source/",
        "https://example.test/fifty-two",
    ],
)
def test_counted_row_url_path_is_plain_lowercase_letters_only(url: str) -> None:
    (review,) = run([finding(source_url=url)])

    assert review.privacy_rule == "strict_format"


def test_counted_row_url_with_plain_path_passes() -> None:
    (review,) = run([finding(source_url="https://example.test/synthetic-source/notes")])

    assert review.privacy_status == "pass"


def test_withheld_row_with_binding_key_five_and_no_source_url_fails_the_evidence_check() -> None:
    (review,) = run([observation(n=3, binding_key=5, source_url=None)], kind="observation")

    assert review.privacy_rule == "strict_format"


def test_withheld_row_with_no_evidence_fails_the_evidence_check() -> None:
    (review,) = run([observation(n=3, source_url=None, binding_key=None)], kind="observation")

    assert review.privacy_rule == "evidence_missing"


@pytest.mark.parametrize(
    "stamp",
    [
        "2026-11-29T05:30:00.5Z",
        "2026-11-29T05:30:00.000000Z",
        "2026-11-29T05:30:00+00:00",
        "2026-11-29T05:30:00-05:00",
        "2026-11-29T05:30Z",
    ],
)
def test_timestamp_with_fraction_or_offset_is_rejected(stamp: str) -> None:
    (review,) = run([observation(n=3, retrieved_at=stamp)], kind="observation")

    assert review.privacy_rule == "strict_format"


def test_withheld_row_timestamp_is_date_only() -> None:
    (review,) = run([observation(n=3, retrieved_at="2026-11-29T05:30:00Z")], kind="observation")

    assert review.row is not None
    assert review.row["retrieved_at"] == "2026-11-29"


def test_counted_row_timestamp_keeps_second_resolution() -> None:
    (review,) = run([observation(retrieved_at="2026-11-29T05:30:00Z")], kind="observation")

    assert review.row is not None
    assert review.row["retrieved_at"] == "2026-11-29T05:30:00Z"


def test_withheld_row_publishes_no_observation_ids_so_their_count_does_not_leak() -> None:
    (short,) = run([finding(n=3, observation_ids=[OPAQUE_A])])
    (long,) = run(
        [finding(n=3, observation_ids=[OPAQUE_A, OPAQUE_B, "fedcba9876543210fedcba9876543211"])]
    )

    assert short.row is not None and long.row is not None
    assert "observation_ids" not in short.row
    assert "observation_ids" not in long.row
    assert short.row == long.row


def test_counted_json_string_ids_with_spaces_are_published_canonically() -> None:
    one, two, three, four, five = (str(i) * 32 for i in range(1, 6))
    (review,) = run(
        [finding(observation_ids=f'["{one}", "{two}", "{three}", "{four}", "{five}"] ')]
    )

    assert review.row is not None
    assert review.row["observation_ids"] == f'["{one}","{two}","{three}","{four}","{five}"]'


def test_integer_figure_under_five_with_no_unit_withholds_the_row() -> None:
    (review,) = run([finding(n=12, figure=3, unit=None)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert "figure" not in review.row


@pytest.mark.parametrize("figure", [3.0, 0, 4])
def test_integer_valued_float_under_five_withholds(figure: float) -> None:
    (review,) = run([finding(n=12, figure=figure, unit=None)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


def test_integer_figure_under_five_with_count_unit_withholds() -> None:
    (review,) = run([finding(n=12, figure=3, unit="count")])

    assert review.row is not None
    assert "figure" not in review.row


def test_unknown_unit_blocks() -> None:
    (review,) = run([finding(n=12, figure=3, unit="bushels")])

    assert review.privacy_rule == "strict_format"


def test_integer_observation_value_under_five_with_no_unit_withholds() -> None:
    (review,) = run([observation(n=12, raw_value=3, unit=None)], kind="observation")

    assert review.row is not None
    assert "raw_value" not in review.row


def test_counted_figure_of_five_publishes() -> None:
    (review,) = run([finding(n=5, figure=5)])

    assert review.row is not None
    assert review.row["figure"] == 5


@pytest.mark.parametrize(
    "word",
    ["lone", "sole", "solo", "duo", "brace", "twain", "nought", "zip", "nada", "decade",
     "century", "grand", "dyad", "triad", "triplet", "twosome", "octuple", "decuple",
     "tenner", "pct", "ppt", "permille"],
)  # fmt: skip
def test_added_quantity_words_block(word: str) -> None:
    (review,) = run([finding(claim=f"The rate was {word} in the sample")])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize(
    "claim",
    ["fi ve firms", "f-i-v-e firms", "fi/ve firms", "tw\u0301o firms", "t-w-o firms", "T W O firms", "fi\u0308ve firms"],
)  # fmt: skip
def test_split_joined_or_marked_number_words_block(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize(
    "claim", ["The series Xv was seen", "The series XVii was seen", "Lone V shape", "The X axis"]
)
def test_mixed_case_roman_and_lone_uppercase_v_or_x_block(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "quantity_in_text"


def test_lowercase_v_and_lone_capital_i_pass() -> None:
    (review,) = run([finding(claim="The v axis and phase I of the review")])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("url", ["https://example.test/abc", "https://example.test/a-b"])
def test_url_path_segments_need_four_letters(url: str) -> None:
    (review,) = run([finding(source_url=url)])

    assert review.privacy_rule == "strict_format"


def test_url_path_segment_of_four_letters_passes() -> None:
    (review,) = run([finding(source_url="https://example.test/notes/jobs-board")])

    assert review.privacy_status == "pass"


def test_configured_source_paths_restrict_the_url_path(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.SOURCE_PATHS_ENV, "/reports/")

    (blocked,) = run([finding(source_url="https://example.test/jobs/notes")])
    (passed,) = run([finding(source_url="https://example.test/reports/notes")])

    assert blocked.privacy_rule == "strict_format"
    assert passed.privacy_status == "pass"


@pytest.mark.parametrize(
    ("char", "letter"),
    [
        ("\u13a0", "d"),
        ("\u13ac", "e"),
        ("\u13da", "s"),
        ("\u0578", "n"),
        ("\u057d", "u"),
        ("\u10d0", "a"),
        ("\u10dd", "o"),
    ],
)
def test_cherokee_armenian_georgian_lookalikes_fold_to_latin(char: str, letter: str) -> None:
    assert guard._skeleton(char) == letter


@pytest.mark.parametrize(
    "claim",
    [
        "Synthetic \u0585lpha Ltd",
        "Synthetic \u13a0lpha Ltd",
        "Synthetic \u10d0lpha Ltd",
        "Synthetic \u0578lpha Ltd",
    ],
)
def test_latin_token_with_cherokee_armenian_or_georgian_letters_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "non_latin_text"


@pytest.mark.parametrize(
    "claim",
    ["Overall, the picture is one of gradual change.", "The rate was half of last year.", "CIVIL society notes", "The third party reviewed it."],
)  # fmt: skip
def test_documented_false_positives_block(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize(
    "text",
    [
        "Quill Synthetic Group Ltd",
        "QuillSyntheticGroupCo",
        "CorpQuillSyntheticGroup",
        "Synthetic Alpha Ltd.Co",
    ],
)
def test_held_name_of_six_or_more_characters_blocks_when_glued(text: str) -> None:
    (review,) = run(
        [finding(claim=text)], held=(*HELD, "Quill Synthetic Group", "Synthetic Alpha Ltd")
    )

    assert review.privacy_rule == "held_name"


@pytest.mark.parametrize("text", ["smart geese flocked", "smart geese", "geese are smart"])
def test_spaced_words_that_contain_a_held_name_still_pass(text: str) -> None:
    (review,) = run([finding(claim=text)], held=(*HELD, "Art Geese"))

    assert review.privacy_status == "pass"


@pytest.mark.parametrize(
    ("name", "target", "lookalike"),
    [
        ("Synthetic Alpha Ltd", "i", "\u0131"),
        ("Synthetic Alpha Ltd", "i", "\u026a"),
        ("Synthetic Alpha Ltd", "l", "\u2113"),
        ("Synthetic Alpha Ltd", "a", "\u0251"),
        ("Quill Synthetic Group", "G", "\u0261"),
        ("Quill Synthetic Group", "r", "\u0280"),
    ],
)
def test_latin_lookalike_inside_a_held_name_blocks(name: str, target: str, lookalike: str) -> None:
    (review,) = run(
        [finding(claim=name.replace(target, lookalike))], held=(*HELD, "Quill Synthetic Group")
    )

    assert review.privacy_rule in {"held_name", "non_latin_text"}


@pytest.mark.parametrize(
    "claim",
    [
        "Synthetic \u0585lpha Ltd",  # Armenian o inside a Latin word
        "Synthetic \u13a0lpha Ltd",  # Cherokee letter
        "Synthetic \u10d0lpha Ltd",  # Georgian letter
        "Synthetic \u4e00lpha Ltd",  # CJK ideograph
    ],
)
def test_token_mixing_latin_with_any_other_script_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "non_latin_text"


@pytest.mark.parametrize("claim", ["Quarterly review notes", "A civil society review"])
def test_common_words_that_look_like_numerals_pass(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


def test_roman_numeral_as_a_whole_token_blocks_in_lowercase_when_valid() -> None:
    (review,) = run([finding(claim="The series reached xv in the sample")])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize("claim", ["The mix of firms changed", "A vi-based index"])
def test_listed_lowercase_roman_words_pass(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


# Review 7


@pytest.mark.parametrize("figure", [3.0000001, 2.9999, 4.5, -3, 0.0, 4.9999999])
@pytest.mark.parametrize("unit", [None, "count"])
def test_any_finite_figure_under_five_withholds_on_a_count_or_unitless_row(
    figure: float, unit: object
) -> None:
    (review,) = run([finding(n=12, figure=figure, unit=unit)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert "figure" not in review.row


@pytest.mark.parametrize("figure", [float("nan"), float("inf"), float("-inf")])
def test_non_finite_figure_blocks_on_counted_and_withheld_rows(figure: float) -> None:
    (counted,) = run([finding(n=12, figure=figure)])
    (withheld,) = run([finding(n=3, figure=figure)])

    assert counted.privacy_rule == "strict_format"
    assert withheld.privacy_rule == "strict_format"


def test_figure_of_five_or_more_on_a_count_row_publishes() -> None:
    (review,) = run([finding(n=5, figure=5.0)])

    assert review.row is not None
    assert review.row["figure"] == 5.0


@pytest.mark.parametrize("unit", ["percent", "ratio"])
@pytest.mark.parametrize("base_n", [3, None, "12", 4.0, True])
def test_rate_without_a_valid_base_n_withholds(unit: str, base_n: object) -> None:
    (review,) = run([finding(n=12, figure=3, unit=unit, base_n=base_n)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert "figure" not in review.row


def test_integer_currency_figure_under_five_withholds() -> None:
    (review,) = run([finding(n=12, figure=3, unit="currency")])

    assert review.row is not None
    assert "figure" not in review.row


@pytest.mark.parametrize(
    "binding", ["SG:two", "SG:one", "SG:six", "SG:twofold", "SG:iii_x", "SG:xv_board"]
)
def test_number_word_or_roman_in_any_binding_token_blocks(binding: str) -> None:
    (review,) = run([observation(binding_key=binding, source_url=None)], kind="observation")

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize(
    "binding", ["ID:synthetic_board", "AB:synthetic_board", "sg:synthetic_board"]
)
def test_binding_prefix_must_be_an_allowlisted_market(binding: str) -> None:
    (review,) = run([observation(binding_key=binding, source_url=None)], kind="observation")

    assert review.privacy_rule == "strict_format"


def test_default_binding_prefixes_are_sg_and_th() -> None:
    for prefix in ("SG", "TH"):
        (review,) = run(
            [observation(binding_key=f"{prefix}:synthetic_board", source_url=None)],
            kind="observation",
        )
        assert review.privacy_status == "pass"


@pytest.mark.parametrize("ids", [[OPAQUE_A] * 4, [OPAQUE_A, OPAQUE_B, OPAQUE_A, OPAQUE_B]])
def test_fewer_than_five_observation_ids_are_not_published(ids: list[str]) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.row is not None
    assert review.row["figure_status"] == "value"
    assert "observation_ids" not in review.row


def test_five_observation_ids_are_published() -> None:
    ids = [str(i) * 32 for i in range(1, 6)]
    (review,) = run([finding(observation_ids=ids)])

    assert review.row is not None
    assert review.row["observation_ids"] == ids


def test_json_string_with_four_ids_is_not_published() -> None:
    (review,) = run([finding(observation_ids=json.dumps([OPAQUE_A] * 4))])

    assert review.row is not None
    assert "observation_ids" not in review.row


def test_brief_with_fewer_than_five_finding_ids_publishes_none() -> None:
    many = {
        f"{i:032x}": {"status": "verified", "privacy_status": "pass", "figure_status": "value"}
        for i in range(1, 6)
    }
    (review,) = run([brief(finding_ids=list(many)[:4])], kind="brief", findings=many)

    assert review.row is not None
    assert "finding_ids" not in review.row


def test_brief_with_five_finding_ids_publishes_them() -> None:
    many = {
        f"{i:032x}": {"status": "verified", "privacy_status": "pass", "figure_status": "value"}
        for i in range(1, 6)
    }
    (review,) = run([brief(finding_ids=list(many))], kind="brief", findings=many)

    assert review.row is not None
    assert review.row["finding_ids"] == list(many)


def test_withheld_row_publishes_no_digest() -> None:
    (review,) = run(
        [observation(n=3, content_sha256=SHA, checksum_sha256="c" * 64)], kind="observation"
    )

    assert review.row is not None
    assert "content_sha256" not in review.row
    assert "checksum_sha256" not in review.row


def test_withheld_row_validates_its_digest_before_dropping_it() -> None:
    (review,) = run([observation(n=3, content_sha256="employers")], kind="observation")

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize("country", ["XX", "SGG", "KP", "sg"])
def test_country_outside_the_allowlist_blocks(country: str) -> None:
    (review,) = run([observation(country=country)], kind="observation")

    assert review.privacy_rule == "strict_format"


def test_country_allowlist_can_be_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(guard.COUNTRIES_ENV, "KP")

    (review,) = run([observation(country="KP")], kind="observation")

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("segment", ["xvii", "mmmm", "vivi-iii"])
def test_roman_numeral_path_segment_blocks(segment: str) -> None:
    (review,) = run([finding(source_url=f"https://example.test/{segment}")])

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize("segment", ["vivid", "civil"])
def test_non_numeral_path_segment_passes(segment: str) -> None:
    (review,) = run([finding(source_url=f"https://example.test/{segment}")])

    assert review.privacy_status == "pass"


# Review 8


def test_missing_count_withholds_the_row() -> None:
    (review,) = run([finding(n=None)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


@pytest.mark.parametrize("base_n", [2, "two", 2.0, True, "3", -7, 10**10, 4.9])
def test_invalid_base_n_withholds_and_is_not_published(base_n: object) -> None:
    (review,) = run([finding(n=12, figure=0.42, unit="percent", base_n=base_n)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert "base_n" not in review.row


@pytest.mark.parametrize("base_n", [2, "two", True, -7])
def test_invalid_base_n_withholds_a_row_with_no_figure(base_n: object) -> None:
    (review,) = run([finding(n=12, figure=None, unit="percent", base_n=base_n)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"
    assert "base_n" not in review.row


def test_rate_with_no_base_n_and_no_figure_withholds() -> None:
    (review,) = run([finding(n=12, figure=None, unit="ratio", base_n=None)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


def test_percent_three_over_base_100_with_small_numerator_withholds() -> None:
    (review,) = run([finding(n=3, figure=3, unit="percent", base_n=100)])

    assert review.row is not None
    assert "figure" not in review.row


def test_percent_three_with_a_real_count_over_a_real_base_publishes() -> None:
    (review,) = run([finding(n=12, figure=3, unit="percent", base_n=400)])

    assert review.row is not None
    assert review.row["figure"] == 3
    assert review.row["figure_status"] == "value"


def test_ratio_quarter_with_small_numerator_withholds() -> None:
    (review,) = run([finding(n=3, figure=0.25, unit="ratio", base_n=12)])

    assert review.row is not None
    assert "figure" not in review.row


def test_percent_without_a_numerator_withholds() -> None:
    (review,) = run([finding(n=None, figure=3, unit="percent", base_n=100)])

    assert review.row is not None
    assert "figure" not in review.row


def test_count_relabelled_as_percent_with_a_small_numerator_withholds() -> None:
    (review,) = run([finding(n=3, figure=3, unit="percent", base_n=12)])

    assert review.row is not None
    assert "figure" not in review.row


@pytest.mark.parametrize("figure", [2.9999, 3.0000001, 4.5])
def test_currency_under_five_withholds_even_with_a_real_count(figure: float) -> None:
    (review,) = run([finding(n=12, figure=figure, unit="currency")])

    assert review.row is not None
    assert "figure" not in review.row


def test_currency_with_a_small_numerator_withholds() -> None:
    (review,) = run([finding(n=2, figure=2.9999, unit="currency")])

    assert review.row is not None
    assert "figure" not in review.row


@pytest.mark.parametrize("n", ["12", True, 2.0])
def test_invalid_numerator_withholds(n: object) -> None:
    (review,) = run([finding(n=n, figure=0.42, unit="percent", base_n=12)])

    assert review.row is not None
    assert "figure" not in review.row
    assert "n" not in review.row


@pytest.mark.parametrize(
    "claim", ["\u0455\u0456\u0445 firms hired", "\u03bf\u03bd\u03b5 firm hired"]
)
def test_confusable_number_words_block_after_skeleton_fold(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "non_latin_text"


def test_glued_number_words_in_a_url_path_block() -> None:
    (review,) = run([finding(source_url="https://example.test/onetwo")])

    assert review.privacy_rule == "strict_format"


def test_glued_number_words_in_a_binding_key_block() -> None:
    (review,) = run(
        [observation(binding_key="SG:onetwo_board", source_url=None)], kind="observation"
    )

    assert review.privacy_rule == "strict_format"


def test_withheld_row_with_null_retrieved_at_withholds_cleanly_and_the_batch_survives() -> None:
    rows = [
        observation(n=3, retrieved_at=None, exported_at="2026-11-29T05:30:00Z"),
        observation(n=12, retrieved_at=None, exported_at="2026-11-29T05:30:00Z"),
    ]

    published = guard.guarded_publish(rows, kind="observation", held_names=HELD, source_hosts=HOSTS)

    assert len(published) == 2
    assert "retrieved_at" not in published[0]
    assert published[0]["figure_status"] == "withheld"


# Review 9: rate arithmetic


@pytest.mark.parametrize(
    ("unit", "figure", "base", "numerator"),
    [
        ("percent", 3, 100, 3),  # implied count 3 under the floor, even with n = 3
        ("percent", 3, 100, 12),  # implied count 3 under the floor, and n is inconsistent
        ("percent", 0.03, 100, 5),  # implied count 0.03
        ("percent", 0.0004, 10000, 5),  # implied count 0.04
        ("percent", 4.9999, 100, 5),  # rounding edge, just under the floor
        ("ratio", 0.25, 12, 3),  # implied count 3
        ("ratio", 0.25, 12, 12),  # implied count 3 under the floor, n is inconsistent
        ("ratio", 1, 5, 25),  # base below numerator
    ],
)
def test_rate_row_under_the_implied_floor_or_inconsistent_withholds(
    unit: str, figure: float, base: int, numerator: int
) -> None:
    (review,) = run([finding(n=numerator, figure=figure, unit=unit, base_n=base)])

    assert review.row is not None
    assert "figure" not in review.row
    assert review.row["figure_status"] == "withheld"


@pytest.mark.parametrize(
    ("unit", "figure", "base", "numerator"),
    [
        ("percent", 3, 400, 12),  # real figure over a real count
        ("percent", 5, 100, 5),  # exactly at the floor
        ("percent", 3, 400, 13),  # within tolerance: max(1, 1% of n)
        ("ratio", 0.5, 10, 5),  # exactly at the floor, ratio form
    ],
)
def test_consistent_rate_row_publishes(unit: str, figure: float, base: int, numerator: int) -> None:
    (review,) = run([finding(n=numerator, figure=figure, unit=unit, base_n=base)])

    assert review.row is not None
    assert review.row["figure"] == figure
    assert review.row["figure_status"] == "value"


def test_rate_outside_the_consistency_tolerance_withholds() -> None:
    (review,) = run([finding(n=14, figure=3, unit="percent", base_n=400)])

    assert review.row is not None
    assert "figure" not in review.row


def test_rate_numerator_at_the_base_limit_withholds_when_base_is_below_it() -> None:
    (review,) = run([finding(n=25, figure=100, unit="percent", base_n=12)])

    assert review.row is not None
    assert "figure" not in review.row


def test_rate_unit_rate_is_refused() -> None:
    (review,) = run([finding(n=12, figure=3, unit="rate", base_n=400)])

    assert review.privacy_rule == "strict_format"


# Review 9: glued number words


@pytest.mark.parametrize(
    "claim", ["fourpeople hired", "threeteam hired", "TwoTeam hired", "The IIIrd round ran"]
)
def test_glued_number_word_in_prose_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize(
    "claim", ["tenant notes", "someone said", "the phone rang", "an onerous task"]
)
def test_three_letter_number_word_inside_prose_word_passes_as_documented(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize(
    "url",
    [
        "https://example.test/thr-ee",
        "https://example.test/onepeople",
        "https://example.test/fourpeople",
        "https://example.test/iiird",
        "https://example.test/tenant-notes",
    ],
)
def test_glued_number_word_in_a_url_path_blocks(url: str) -> None:
    (review,) = run([finding(source_url=url)])

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize("binding", ["SG:onepeople", "SG:fourpeople_board", "SG:thr_ee_board"])
def test_glued_number_word_in_a_binding_key_blocks(binding: str) -> None:
    (review,) = run([observation(binding_key=binding, source_url=None)], kind="observation")

    assert review.privacy_rule == "strict_format"


# Review 10: base_n is input-only, percent and ratio only, with a complement floor


UNIT_CASES = [None, "count", "currency"]


@pytest.mark.parametrize("unit", UNIT_CASES)
def test_base_n_on_a_non_rate_unit_withholds_the_finding(unit: object) -> None:
    (review,) = run([finding(n=5, figure=40, unit=unit, base_n=10)])

    assert review.row is not None
    assert "figure" not in review.row
    assert "base_n" not in review.row


@pytest.mark.parametrize("unit", UNIT_CASES)
def test_base_n_on_a_non_rate_unit_withholds_the_observation(unit: object) -> None:
    (review,) = run([observation(n=5, raw_value=40, unit=unit, base_n=10)], kind="observation")

    assert review.row is not None
    assert "raw_value" not in review.row
    assert "base_n" not in review.row


def test_base_n_on_an_unknown_unit_is_refused() -> None:
    (review,) = run([finding(n=5, figure=40, unit="bushels", base_n=10)])

    assert review.privacy_rule == "strict_format"


@pytest.mark.parametrize(
    "numerator, base",
    [(5, 6), (5, 9), (1000, 1003), (5, 8)],
)
def test_complement_under_the_floor_withholds(numerator: int, base: int) -> None:
    (review,) = run([finding(n=numerator, figure=50, unit="percent", base_n=base)])

    assert review.row is not None
    assert "figure" not in review.row
    assert "base_n" not in review.row


def test_percent_83_with_a_numerator_of_five_and_base_six_withholds() -> None:
    (review,) = run([finding(n=5, figure=83, unit="percent", base_n=6)])

    assert review.row is not None
    assert "figure" not in review.row


def test_complement_at_the_floor_passes_the_complement_rule() -> None:
    (review,) = run([finding(n=5, figure=50, unit="percent", base_n=10)])

    assert review.row is not None
    assert review.row["figure"] == 50


def test_base_n_is_never_published_on_a_consistent_rate_row() -> None:
    (review,) = run([finding(n=12, figure=3, unit="percent", base_n=400)])

    assert review.row is not None
    assert review.row["figure"] == 3
    assert "base_n" not in review.row


def test_base_n_is_never_published_on_an_observation_rate_row() -> None:
    (review,) = run(
        [observation(n=12, raw_value=3, unit="percent", base_n=400)], kind="observation"
    )

    assert review.row is not None
    assert review.row["raw_value"] == 3
    assert "base_n" not in review.row


@pytest.mark.parametrize("base_n", [None, 12, 13])
def test_rate_row_with_no_figure_still_needs_a_valid_complement(base_n: object) -> None:
    (review,) = run([finding(n=12, figure=None, unit="percent", base_n=base_n)])

    assert review.row is not None
    assert "base_n" not in review.row
    assert review.row["figure_status"] == "withheld"


@pytest.mark.parametrize("ordinal", ["Vth", "Xth", "Xst", "IIIrd"])
def test_roman_with_any_length_ordinal_suffix_blocks(ordinal: str) -> None:
    (review,) = run([finding(claim=f"The {ordinal} round ran")])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize(
    "word",
    [
        "duet",
        "quartet",
        "quintet",
        "sextet",
        "septet",
        "octet",
        "tetrad",
        "septuple",
        "quadrillion",
        "nonillion",
    ],
)
def test_added_group_and_large_number_words_block(word: str) -> None:
    (review,) = run([finding(claim=f"A {word} of firms hired")])

    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize("claim", ["Freight costs rose", "The weight of evidence", "Height rose"])
def test_listed_eight_ending_words_pass(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_status == "pass"


def test_schema_matches_the_guard_allowlist() -> None:
    import importlib.util
    import sys

    from app.services import betty_research_guard as guard

    script = Path(__file__).resolve().parents[3] / "scripts" / "betty" / "create_research_tables.py"
    spec_ = importlib.util.spec_from_file_location("create_research_tables_schema", script)
    assert spec_ is not None and spec_.loader is not None
    module = importlib.util.module_from_spec(spec_)
    sys.modules[spec_.name] = module
    spec_.loader.exec_module(module)
    kinds = {"observations": "observation", "findings": "finding", "briefs": "brief"}
    for table in module.TABLES:
        kind = kinds[table.name.rsplit("_", 1)[-1]]
        labels = {c.label for c in table.columns}
        assert (
            labels - guard.GUARD_OUTPUT_FIELDS
            == guard.PUBLISHABLE_FIELDS[kind] - guard.INPUT_ONLY_FIELDS
        ), kind


# Review 11: a count-like row publishes at most one count-like integer

NO_UNIT = object()


@pytest.mark.parametrize("unit", ["count", "currency", None, NO_UNIT])
def test_count_like_figure_different_from_n_withholds(unit: object) -> None:
    row = finding(n=100, figure=97, unit="count")
    if unit is NO_UNIT:
        del row["unit"]
    else:
        row["unit"] = unit
    (review,) = run([row])

    assert review.row is not None
    assert "figure" not in review.row
    assert review.row["figure_status"] == "withheld"


@pytest.mark.parametrize("unit", ["count", "currency", None])
def test_count_like_figure_equal_to_n_publishes(unit: object) -> None:
    (review,) = run([finding(n=100, figure=100, unit=unit)])

    assert review.row is not None
    assert review.row["figure"] == 100
    assert review.row["figure_status"] == "value"


def test_count_like_raw_value_different_from_n_withholds() -> None:
    (review,) = run([observation(n=100, raw_value=97, unit="count")], kind="observation")

    assert review.row is not None
    assert "raw_value" not in review.row
    assert review.row["figure_status"] == "withheld"


def test_count_row_with_no_value_field_publishes() -> None:
    row = finding(n=5, unit="count")
    del row["figure"]
    (review,) = run([row])

    assert review.row is not None
    assert review.row["figure_status"] == "value"


def test_only_n_and_value_fields_are_numeric_in_the_allowlist() -> None:
    numeric = {
        k
        for k, rule in guard.FIELD_RULES.items()
        if rule in (guard._is_number, guard._is_count_value)
    }

    assert numeric == {"n", "raw_value", "figure"}


# Review 11: batch differencing (optional, caller-keyed)


def _batch_findings(counts: list[int]) -> list[dict[str, object]]:
    rows = []
    for index, n in enumerate(counts):
        row = finding(n=n, figure=n, unit="count")
        row["row_id"] = str(index + 1) * 32
        rows.append(row)
    return rows


def _group_publish(rows: list[dict[str, object]]) -> list[dict[str, object]]:
    return guard.guarded_publish(
        rows,
        kind="finding",
        held_names=HELD,
        findings_by_id=FINDINGS,
        source_hosts=HOSTS,
        batch_group_keys=("claim",),
    )


def test_batch_counts_under_five_apart_withhold_both_rows() -> None:
    published = _group_publish(_batch_findings([50, 47]))

    assert [row.get("figure") for row in published] == [None, None]
    assert all(row["figure_status"] == "withheld" for row in published)


def test_batch_counts_five_or_more_apart_publish() -> None:
    published = _group_publish(_batch_findings([50, 45]))

    assert [row["figure"] for row in published] == [50, 45]


def test_batch_equal_counts_publish() -> None:
    published = _group_publish(_batch_findings([50, 50]))

    assert [row["figure"] for row in published] == [50, 50]


def test_batch_check_is_off_without_group_keys() -> None:
    published = guard.guarded_publish(
        _batch_findings([50, 47]),
        kind="finding",
        held_names=HELD,
        findings_by_id=FINDINGS,
        source_hosts=HOSTS,
    )

    assert [row["figure"] for row in published] == [50, 47]


def test_check_batch_differences_names_the_rows_to_withhold() -> None:
    rows = [
        {"claim": "A", "n": 50},
        {"claim": "A", "n": 47},
        {"claim": "B", "n": 50},
        {"claim": "A", "n": 90},
    ]

    assert guard.check_batch_differences(rows, ("claim",)) == frozenset({0, 1})


def test_check_batch_differences_ignores_rows_with_no_valid_count() -> None:
    rows = [{"claim": "A", "n": 50}, {"claim": "A", "n": None}, {"claim": "A"}]

    assert guard.check_batch_differences(rows, ("claim",)) == frozenset()


# Review 11: rate arithmetic never raises, and a single bad row is withheld alone


def test_overflowing_rate_row_is_withheld_alone() -> None:
    bad = finding(n=12, figure=1e308, unit="ratio", base_n=10**9)
    good = finding(n=12, figure=3, unit="percent", base_n=400)
    good["row_id"] = "4" * 32
    reviews = run([bad, good])

    assert reviews[0].row is not None and reviews[0].row["figure_status"] == "withheld"
    assert reviews[1].row is not None and reviews[1].row["figure"] == 3


@pytest.mark.parametrize("value", [float("nan"), float("inf"), float("-inf")])
def test_non_finite_rate_figure_blocks_without_raising(value: float) -> None:
    (review,) = run([finding(n=12, figure=value, unit="ratio", base_n=400)])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "strict_format"


# Review 12: single-letter numeral runs split by separators


@pytest.mark.parametrize(
    "claim",
    ["I I I", "i v", "i-v", "i.v", "i/v", "i x", "I, V and X", "SG i_i_i"],
)
def test_split_single_letter_numeral_run_blocks_in_free_text(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "quantity_in_text"


def test_split_single_letter_numeral_run_blocks_in_metric() -> None:
    (review,) = run([observation(metric="i v")], kind="observation")

    assert review.privacy_status == "block"
    assert review.privacy_rule == "quantity_in_text"


@pytest.mark.parametrize("key", ["SG:i_i_i", "SG:i_v"])
def test_split_single_letter_numeral_run_blocks_in_binding_key(key: str) -> None:
    (review,) = run([observation(binding_key=key)], kind="observation")

    assert review.privacy_status == "block"


def test_split_single_letter_numeral_run_blocks_in_url_path() -> None:
    (review,) = run(
        [observation(source_url="https://example.test/i-i-i-report")], kind="observation"
    )

    assert review.privacy_status == "block"


@pytest.mark.parametrize(
    "claim",
    [
        "I will report the findings later.",
        "I think the sample grew in the period.",
        "I",
        "Reading the note, I agree the letter sits in the margin.",
        "I agree that the pattern is stable across the sample.",
    ],
)
def test_lone_or_pronoun_i_passes(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "pass"


# Review 12: tolerance is the stated rounding bound, not 1 percent of n


def test_rate_row_just_outside_the_rounding_bound_withholds_at_n_100() -> None:
    (review,) = run([finding(n=100, figure=2.5, unit="percent", base_n=3968)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


def test_rate_row_just_outside_the_rounding_bound_withholds_at_n_1000() -> None:
    (review,) = run([finding(n=1000, figure=2.5, unit="percent", base_n=39680)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


def test_rate_rows_within_the_rounding_bound_publish() -> None:
    (at_100,) = run([finding(n=100, figure=2.5, unit="percent", base_n=4000)])
    (at_1000,) = run([finding(n=1000, figure=2.5, unit="percent", base_n=40000)])

    assert at_100.row is not None and at_100.row["figure_status"] == "value"
    assert at_1000.row is not None and at_1000.row["figure_status"] == "value"


# Review 12: a huge integer figure blocks its own row only


def test_huge_integer_figure_blocks_only_its_row() -> None:
    bad = finding(n=12, figure=10**400, unit="ratio", base_n=400)
    good = finding(n=12, figure=3, unit="percent", base_n=400)
    good["row_id"] = "5" * 32
    reviews = run([bad, good])

    assert reviews[0].privacy_status == "block"
    assert reviews[1].row is not None and reviews[1].row["figure"] == 3


# Review 12: empty group keys are an error, not a silent off switch


def test_empty_batch_group_keys_raise() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish(
            _batch_findings([50, 47]),
            kind="finding",
            held_names=HELD,
            findings_by_id=FINDINGS,
            source_hosts=HOSTS,
            batch_group_keys=[],
        )


# Review 12: duplicate IDs do not count toward the five-entry threshold


def test_duplicate_observation_ids_below_five_distinct_are_omitted() -> None:
    row = finding(n=12, figure=12, unit="count", observation_ids=[OPAQUE_A] * 5)
    (review,) = run([row])

    assert review.row is not None
    assert "observation_ids" not in review.row


def test_five_distinct_observation_ids_are_published() -> None:
    ids = [str(i) * 32 for i in range(1, 6)]
    (review,) = run([finding(n=12, figure=12, unit="count", observation_ids=ids)])

    assert review.row is not None
    assert review.row["observation_ids"] == ids


# Review 13: lookalike numerals in free text, metric, and diacritics


@pytest.mark.parametrize(
    "claim",
    [
        "\u0456\u0456\u0456 of the employers",  # Cyrillic small i
        "\u0406 \u0406 \u0406 of the employers",  # Cyrillic capital I
        "\u0406\u0425 of the employers",  # Cyrillic capital I and X
        "\u0399\u0399\u0399 of the employers",  # Greek capital iota
        "\u03b9 v of the employers",  # Greek small iota and v
        "\u0130V of the employers",  # I with dot above and V
        "\u00cdV of the employers",  # I with acute and V
    ],
)
def test_lookalike_numeral_run_blocks_in_free_text(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "block"
    assert review.privacy_rule in {"non_latin_text", "quantity_in_text"}


def test_lookalike_numeral_run_blocks_in_metric() -> None:
    (review,) = run([observation(metric="\u0406 \u0406 \u0406")], kind="observation")

    assert review.privacy_status == "block"
    assert review.privacy_rule in {"non_latin_text", "quantity_in_text"}


# Review 13: repeated i, v and x tallies block as whole tokens only


@pytest.mark.parametrize("claim", ["iiii of them", "xxxx of them", "vv of them", "IIIi of them"])
def test_repeated_numeral_tally_token_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_rule == "quantity_in_text"


def test_ordinary_words_with_numeral_letters_pass() -> None:
    claim = "The mix did not change, the civil and mild vivid patterns held."
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "pass"


# Review 13: declared precision of a float figure


def test_declared_one_decimal_figure_keeps_the_tighter_tolerance() -> None:
    (review,) = run([finding(n=100, figure=3.0, unit="percent", base_n=3310)])

    assert review.row is not None
    assert review.row["figure_status"] == "withheld"


def test_integer_figure_keeps_the_wider_integer_tolerance() -> None:
    (review,) = run([finding(n=100, figure=3, unit="percent", base_n=3310)])

    assert review.row is not None
    assert review.row["figure_status"] == "value"


# Review 14: Latin-only free text. Any non-Latin letter blocks by design.


@pytest.mark.parametrize(
    "claim",
    [
        "\u0269\u0269\u0269 of the employers",  # IPA small iota
        "\u0269 v of the employers",
        "\u0196 of the employers",  # Latin capital iota
        "\u0268 of the employers",  # IPA small barred i
        "\u0197 of the employers",  # IPA capital barred i
        "\u04c0 of the employers",  # Cyrillic palochka
        "\u053b of the employers",  # Armenian small ini
        "\u01c0\u01c0\u01c0 of the employers",  # Latin letter dental click
    ],
)
def test_non_latin_letter_blocks_as_non_latin_text(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "non_latin_text"


def test_every_code_point_in_the_named_blocks_blocks_unless_it_is_latin_after_nfkd() -> None:
    import unicodedata

    blocks = [
        (0x0250, 0x02AF),  # IPA Extensions
        (0x0180, 0x024F),  # Latin Extended-B
        (0x0370, 0x03FF),  # Greek and Coptic
        (0x0400, 0x04FF),  # Cyrillic
        (0x0530, 0x058F),  # Armenian
        (0x10A0, 0x10FF),  # Georgian
        (0x13A0, 0x13FF),  # Cherokee
        (0x2100, 0x214F),  # Letterlike Symbols
        (0x2150, 0x218F),  # Number Forms
        (0x2460, 0x24FF),  # Enclosed Alphanumerics
        (0x1D400, 0x1D7FF),  # Mathematical Alphanumeric Symbols
        (0xFF00, 0xFFEF),  # Halfwidth and Fullwidth Forms
    ]
    rows = []
    expected_blocks = []
    for low, high in blocks:
        for cp in range(low, high + 1):
            ch = chr(cp)
            if unicodedata.category(ch) in ("Mn", "Me"):
                continue  # combining marks are dropped by design
            base = "".join(
                c
                for c in unicodedata.normalize("NFKD", ch)
                if unicodedata.category(c) not in ("Mn", "Me")
            )
            if all(ord(c) <= 0x017F for c in base):
                continue  # NFKD gives only Latin-range text: the normal checks decide
            rows.append(finding(claim=f"The sample {ch} rose.", n=12, figure=12, unit="count"))
            expected_blocks.append(ch)
    reviews = run(rows)

    published = [
        ch for ch, review in zip(expected_blocks, reviews, strict=True) if review.row is not None
    ]
    assert published == []


@pytest.mark.parametrize(
    "claim",
    [
        "The Z\u00fcrich office reported steady hiring.",
        "A caf\u00e9 in S\u00e3o Paulo described demand.",
        "The na\u00efve model ignored the \u00c5ngstr\u00f6m scale.",
        "The \u0141\u00f3d\u017a office and the \u0110\u00e0 Nang team reported stable intake.",
        "The \u00c5 sign and the \u00d8resund link were discussed.",
    ],
)
def test_accented_latin_names_pass(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "pass"


@pytest.mark.parametrize("claim", ["\u0130V of the employers", "\u00cdV of the employers"])
def test_latin_letter_with_diacritic_before_a_numeral_still_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim, n=12, figure=12, unit="count")])

    assert review.privacy_status == "block"
    assert review.privacy_rule == "quantity_in_text"


_HELD_SHA256 = {
    "account-vision-held-copy.rows.json": "d37d6cef65cd7a28f8a62bc6e0a48038582e608b3a79099e3920bf07f654ddcf",
    "account-vision-singapore.rows.json": "83bb6c3e6c9bc254ad910671b54485d6ee35bdb4495c5e3d7a09c1a52301756f",
}


def test_default_held_name_sources_are_packaged_and_pinned() -> None:
    package_dir = Path(guard.__file__).resolve().parent
    for default, name in (
        (guard.HELD_COPY_DEFAULT, "account-vision-held-copy.rows.json"),
        (guard.HELD_SINGAPORE_DEFAULT, "account-vision-singapore.rows.json"),
    ):
        assert default.name == name
        assert default.is_relative_to(package_dir)
        assert hashlib.sha256(default.read_bytes()).hexdigest() == _HELD_SHA256[name]


def test_packaged_held_name_sources_match_frontend_when_checkout_has_it() -> None:
    frontend_lib = Path(guard.__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "betty"
    if not frontend_lib.is_dir():
        pytest.skip("frontend checkout not present (backend image or wheel build)")
    for name in _HELD_SHA256:
        assert (frontend_lib / name).read_bytes() == guard.HELD_COPY_DEFAULT.parent.joinpath(
            name
        ).read_bytes()
