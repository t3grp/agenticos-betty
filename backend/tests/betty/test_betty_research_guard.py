"""Betty research guard: free-text rule, strict formats, held names, briefs, fail-closed errors.

Fixtures are synthetic. The held names below are invented; the real list is only read
from the rows files, and the tests never print it.
"""

import datetime as dt
import json
import math
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

from app.services import betty_research_guard as guard

HELD = ("Synthetic Alpha Ltd", "Quill Synthetic Group", "Vexa", "Zyx")
SHA = "a" * 64
OBS = "obs_0123456789abcdef"
OBS2 = "obs_fedcba9876543210"
FND = "fnd_0123456789abcdef"
FINDINGS: dict[str, Mapping[str, object]] = {
    FND: {"status": "verified", "privacy_status": "pass", "figure_status": "value"}
}


def observation(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": SHA,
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
        "observation_ids": [OBS, OBS2],
    }
    row.update(overrides)
    return row


def brief(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {"summary": "Synthetic brief text", "finding_ids": [FND]}
    row.update(overrides)
    return row


def run(
    rows: Sequence[Mapping[str, object]],
    kind: str = "finding",
    findings: Mapping[str, Mapping[str, object]] = FINDINGS,
) -> list[guard.Review]:
    return guard.review_rows(
        rows,
        kind=kind,
        held_names=HELD,
        findings_by_id=findings,  # type: ignore[arg-type]
    )


def published(
    rows: Sequence[Mapping[str, object]], kind: str = "finding"
) -> list[dict[str, object]]:
    return guard.guarded_publish(
        rows,
        kind=kind,
        held_names=HELD,
        findings_by_id=FINDINGS,  # type: ignore[arg-type]
    )


# Withheld rows: nothing of the figure survives in any text field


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


def test_withheld_row_nulls_every_free_text_field() -> None:
    (review,) = run(
        [
            observation(
                n=3, raw_value=0.9, metric="Synthetic postings", source_group="Synthetic group"
            )
        ],
        kind="observation",
    )

    assert review.row is not None
    assert review.row["metric"] == guard.PLACEHOLDER
    assert review.row["source_group"] == guard.PLACEHOLDER
    assert review.row["raw_value"] is None
    assert "Synthetic postings" not in json.dumps(review.row)


def test_withheld_finding_check_note_is_replaced() -> None:
    (review,) = run([finding(n=3, check_note="Synthetic check note")])

    assert review.row is not None
    assert review.row["check_note"] == guard.PLACEHOLDER


def test_withheld_row_with_a_figure_bearing_id_blocks() -> None:
    (review,) = run([finding(n=3, observation_ids=["employers_72_percent"])])

    assert review.privacy_rule == "strict_format"


def test_withheld_row_with_a_figure_in_a_strict_field_blocks() -> None:
    (review,) = run(
        [observation(n=3, binding_key="ab:employers-72-percent-share")], kind="observation"
    )

    assert review.privacy_rule == "strict_format"


def test_output_rows_carry_privacy_status_pass() -> None:
    (row,) = published([finding()])

    assert row["privacy_status"] == "pass"
    assert row["figure_status"] == "value"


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
        "Phase I hiring",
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
        "Double the hires in the period",
        "no one applied",
        "\N{ARABIC-INDIC DIGIT THREE} employers were listed",
        "\N{ROMAN NUMERAL TEN} employers were listed",
        "½ of the firms hired",
        "Demand rose \N{FULLWIDTH DIGIT FIVE} percent",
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
        "Demand for analysts rose",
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


# Strict formats on every field, withheld rows included


@pytest.mark.parametrize(
    "overrides",
    [
        {"binding_key": "employers-72-percent-share", "source_url": None},
        {"binding_key": "ab:employers_percent_share", "source_url": None},
        {"binding_key": "ab:employers_72", "source_url": None},
        {"content_sha256": "employers"},
        {"content_sha256": "A" * 64},
        {"source_url": "http://example.test/x"},
        {"source_url": "not a url"},
        {"source_url": "https://example.test/employers-72-percent"},
        {"source_url": "https://example.test/report?share=72%25"},
        {"retrieved_at": 1700000000},
        {"retrieved_at": "2026-11-29"},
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
        {"source_url": "https://example.test/2026/jobs/12345"},
        {"binding_key": "ab:synthetic_board"},
        {"retrieved_at": dt.datetime(2026, 11, 29, 5, 30, tzinfo=dt.UTC)},
        {"raw_value": 0.0},
    ],
)
def test_strict_field_that_matches_passes(overrides: dict[str, object]) -> None:
    (review,) = run([observation(**overrides)], kind="observation")

    assert review.privacy_status == "pass"


def test_observation_ids_as_a_json_string_list_pass_and_malformed_json_blocks() -> None:
    (ok,) = run([finding(observation_ids=f'["{OBS}", "{OBS2}"]')])
    (bad,) = run([finding(observation_ids='["obs_0123456789abcdef", ')])

    assert ok.privacy_status == "pass"
    assert bad.privacy_rule in {"evidence_missing", "strict_format"}


def test_status_is_checked_against_the_table_enum() -> None:
    (review,) = run([finding(status="published")])

    assert review.privacy_rule == "strict_format"


def test_published_is_a_brief_status_only() -> None:
    (review,) = run([brief(status="published")], kind="brief")

    assert review.privacy_status == "pass"


def test_enum_value_that_is_a_list_blocks_without_a_crash() -> None:
    (review,) = run([finding(status=["draft"])])

    assert review.privacy_rule == "unknown_field"


@pytest.mark.parametrize("ids", [["obs-1"], ["employers_72_percent"], "obs_1"])
def test_observation_ids_must_match_the_id_format(ids: object) -> None:
    (review,) = run([finding(observation_ids=ids)])

    assert review.privacy_rule in {"strict_format", "evidence_missing"}


# Mixed scripts and confusables, before the held-name scan


@pytest.mark.parametrize(
    "claim",
    [
        "Synthe\N{CYRILLIC SMALL LETTER TE}ic demand rose",
        "Demand \N{GREEK SMALL LETTER ALPHA}nalysts rose",
        "Synthetic Alpha Ltd with \N{CYRILLIC CAPITAL LETTER A}lpha",
    ],
)
def test_token_mixing_latin_with_cyrillic_or_greek_blocks(claim: str) -> None:
    (review,) = run([finding(claim=claim)])

    assert review.privacy_rule == "mixed_script"


def test_pure_cyrillic_lookalike_of_a_held_name_blocks() -> None:
    (review,) = run(
        [
            finding(
                claim="\N{CYRILLIC SMALL LETTER IZHITSA}\N{CYRILLIC SMALL LETTER IE}\N{CYRILLIC SMALL LETTER HA}\N{CYRILLIC SMALL LETTER A} notes"
            )
        ]
    )

    assert review.privacy_rule == "held_name"


def test_pure_cyrillic_text_without_a_held_name_passes() -> None:
    (review,) = run(
        [
            finding(
                claim="\N{CYRILLIC CAPITAL LETTER PE}\N{CYRILLIC SMALL LETTER ER}\N{CYRILLIC SMALL LETTER I}\N{CYRILLIC SMALL LETTER VE}\N{CYRILLIC SMALL LETTER IE}\N{CYRILLIC SMALL LETTER TE} \N{CYRILLIC SMALL LETTER EM}\N{CYRILLIC SMALL LETTER I}\N{CYRILLIC SMALL LETTER ER}"
            )
        ]
    )

    assert review.privacy_status == "pass"


# Held names: normalisation, plurals, spacing, keys, short names


@pytest.mark.parametrize(
    "text",
    [
        "Synthetic Alpha Ltd",
        "Synthétic Alpha Ltd",
        "Synthetic Alpha Ltd́",
        "Synthetic Alpha Ltds",
        "Synthetic Alpha Ltd's",
        "Quill Synthetic Groups",
        "S y n t h e t i c Alpha Ltd",
        "Synthetic/Alpha/Ltd",
        "V.e.x.a Corp",
        "VEXAS",
        "Z.y.x Holdings",
        "Synthetic​Alpha Ltd",
        "Synthetic\x07Alpha Ltd",
        "Synthetic\N{NO-BREAK SPACE}Alpha\N{NO-BREAK SPACE}Ltd",
        "Synthetic.Alpha.Ltd",
    ],
)
def test_held_name_variants_block(text: str) -> None:
    (review,) = run([finding(claim=text)])

    assert review.privacy_rule == "held_name"


def test_held_name_in_a_key_blocks() -> None:
    (review,) = run([finding(**{"Synthetic Alpha Ltd": "x"})])

    assert review.privacy_rule == "held_name"
    assert "Synthetic Alpha" not in repr(review)


def test_held_name_in_a_brief_summary_blocks() -> None:
    (review,) = run([brief(summary="Quill​Synthetic.Group hired")], kind="brief")

    assert review.privacy_rule == "held_name"


def test_spaced_match_over_blocks_a_word_that_contains_a_short_name() -> None:
    (review,) = run([finding(claim="The vexation of the sample grew")])

    assert review.privacy_rule == "held_name"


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


def test_list_of_nested_mappings_blocks() -> None:
    (review,) = run([finding(observation_ids=[{"n": 3}])])

    assert review.privacy_rule == "unknown_field"


def test_guard_owned_fields_in_input_block() -> None:
    (review,) = run([finding(figure_status="value")])

    assert review.privacy_rule == "unknown_field"


def test_missing_evidence_rejects() -> None:
    (review,) = run([finding(content_sha256=None, checksum_sha256=None)])

    assert review.privacy_rule == "evidence_missing"


def test_missing_count_rejects() -> None:
    (review,) = run([finding(n=None)])

    assert review.privacy_rule == "count_missing"


def test_finding_without_observation_ids_rejects() -> None:
    (review,) = run([finding(observation_ids=[])])

    assert review.privacy_rule == "evidence_missing"


# Briefs: only verified, passing, unwithheld findings


def test_brief_finding_ids_must_be_a_list() -> None:
    (review,) = run([brief(finding_ids=FND)], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_an_unknown_finding_blocks() -> None:
    (review,) = run([brief(finding_ids=["fnd_ffffffffffffffff"])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_a_withheld_finding_blocks() -> None:
    withheld = {FND: {"status": "verified", "privacy_status": "pass", "figure_status": "withheld"}}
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
    (review,) = run([brief()], kind="brief", findings={FND: state})

    assert review.privacy_rule == "unverified_finding"


def test_brief_with_an_empty_finding_list_blocks() -> None:
    (review,) = run([brief(finding_ids=[])], kind="brief")

    assert review.privacy_rule == "unverified_finding"


def test_brief_citing_only_verified_passing_findings_passes() -> None:
    (review,) = run([brief()], kind="brief")

    assert review.privacy_status == "pass"


def test_brief_without_the_batch_findings_raises() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([brief()], kind="brief", held_names=HELD)  # type: ignore[call-arg]


# Fail closed


def test_unknown_row_kind_raises_a_guard_error_not_a_key_error() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([finding()], kind="bogus", held_names=HELD)  # type: ignore[arg-type]


def test_empty_held_list_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.review_rows([finding()], kind="finding", held_names=[])


def test_blank_held_name_refuses_to_review() -> None:
    with pytest.raises(guard.ResearchGuardError):
        guard.guarded_publish([finding()], kind="finding", held_names=["Synthetic Alpha Ltd", " "])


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
        rows,
        kind="finding",
        findings_by_id=FINDINGS,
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


@pytest.mark.parametrize("which", ["copy", "singapore"])
def test_missing_list_file_blocks_everything(tmp_path: Path, which: str) -> None:
    copy_path, sg_path = write_sources(tmp_path)
    missing = tmp_path / "gone.rows.json"
    paths = {
        "copy": {"held_copy_path": missing, "singapore_path": sg_path},
        "singapore": {"held_copy_path": copy_path, "singapore_path": missing},
    }[which]

    with pytest.raises(guard.ResearchGuardError) as info:
        guard.publish_research_rows([finding()], kind="finding", findings_by_id=FINDINGS, **paths)

    assert info.value.details == {"source": "gone.rows.json", "error": "FileNotFoundError"}


def test_unreadable_list_file_blocks_everything(tmp_path: Path) -> None:
    copy_path, _ = write_sources(tmp_path)
    directory = tmp_path / "a-directory.rows.json"
    directory.mkdir()

    with pytest.raises(guard.ResearchGuardError):
        guard.publish_research_rows(
            [finding()],
            kind="finding",
            findings_by_id=FINDINGS,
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
    assert set(options["findings"]["privacy_rule"]) == set(guard.PRIVACY_RULES)
    assert set(options["findings"]["figure_status"]) == set(guard.FIGURE_STATUS)
    assert set(options["findings"]["privacy_status"]) == set(guard.PRIVACY_STATUS)
