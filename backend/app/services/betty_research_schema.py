"""The research table contract the publication step relies on (#222). Stdlib only.

The expected columns are the ones scripts/betty/create_research_tables.py creates; a test keeps this
file equal to workflows/betty-research/v7/binding-manifest.json. The publication step refuses any table
whose name, visibility or live columns differ, so a substituted or edited table is never read as evidence.
"""

from collections.abc import Iterable, Mapping
from typing import cast

PREFIX = "Betty · research_"
VISIBILITY = "team"

_UNIT = ("count", "percent", "ratio", "currency")
_FIGURE = ("value", "withheld")
_PRIVACY = ("pass", "block")
_WITHHELD = ("small_count",)
_EVIDENCE = (
    ("source_url", "url", ()),
    ("binding_key", "text", ()),
    ("retrieved_at", "datetime", ()),
    ("exported_at", "datetime", ()),
    ("content_sha256", "text", ()),
    ("checksum_sha256", "text", ()),
)

EXPECTED: dict[str, dict[str, tuple[str, tuple[str, ...]]]] = {
    "observations": {
        "row_id": ("text", ()),
        "source_group": ("text", ()),
        "collected_on": ("date", ()),
        "country": ("text", ()),
        "metric": ("text", ()),
        "as_of_month": ("text", ()),
        "period_start": ("date", ()),
        "period_end": ("date", ()),
        "raw_value": ("number", ()),
        "figure": ("number", ()),
        "n": ("integer", ()),
        "unit": ("single_select", _UNIT),
        "figure_status": ("single_select", _FIGURE),
        "withheld_reason": ("single_select", _WITHHELD),
        **{label: (kind, opts) for label, kind, opts in _EVIDENCE},
    },
    "findings": {
        "row_id": ("text", ()),
        "claim": ("long_text", ()),
        "period_start": ("date", ()),
        "period_end": ("date", ()),
        "figure": ("number", ()),
        "raw_value": ("number", ()),
        "n": ("integer", ()),
        "unit": ("single_select", _UNIT),
        "figure_status": ("single_select", _FIGURE),
        "withheld_reason": ("single_select", _WITHHELD),
        "observation_ids": ("long_text", ()),
        "status": ("single_select", ("draft", "verified", "disputed")),
        "check_status": ("single_select", ("pending", "verified", "disputed")),
        "check_note": ("long_text", ()),
        "privacy_status": ("single_select", _PRIVACY),
        **{label: (kind, opts) for label, kind, opts in _EVIDENCE},
    },
    "briefs": {
        "row_id": ("text", ()),
        "brief_date": ("date", ()),
        "source_group": ("text", ()),
        "summary": ("long_text", ()),
        "finding_ids": ("long_text", ()),
        "status": ("single_select", ("draft", "published")),
        "privacy_status": ("single_select", _PRIVACY),
    },
}


def schema_problems(
    slot: str, *, name: str, visibility: str, columns: Iterable[Mapping[str, object]]
) -> list[str]:
    """Reasons this live table is not the research table for `slot`; empty when it is.

    Each column is a mapping with label, type, archived and options (a list of label strings).
    """
    expected = EXPECTED.get(slot)
    if expected is None:
        return [f"unknown research slot {slot!r}"]
    problems: list[str] = []
    if name != f"{PREFIX}{slot}":
        problems.append("table name is not the research table name")
    if visibility != VISIBILITY:
        problems.append("table visibility is not team")
    live = [c for c in columns if not c.get("archived")]
    labels = [str(c.get("label")) for c in live]
    if len(set(labels)) != len(labels):
        problems.append("duplicate live column labels")
    actual = {
        str(c.get("label")): (
            str(c.get("type")),
            tuple(sorted(str(o) for o in cast(Iterable[object], c.get("options") or []))),
        )
        for c in live
    }
    wanted = {label: (kind, tuple(sorted(opts))) for label, (kind, opts) in expected.items()}
    if actual != wanted:
        missing = sorted(set(wanted) - set(actual))
        extra = sorted(set(actual) - set(wanted))
        problems.append(
            f"live columns differ (missing {missing}, extra {extra}, or type/options differ)"
        )
    return problems
