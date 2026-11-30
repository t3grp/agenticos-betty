"""Privacy floor, held-name scan and evidence check for Betty research rows.

Workflow code nodes call `guarded_publish` before a research row is stored for
publishing. Any failure raises `ResearchGuardError`, so a caller that gets an
exception publishes nothing. A held name is never echoed in a message or detail.
"""

import json
import os
import re
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.core.exceptions import AppException

PRIVACY_FLOOR = 5
HELD_NAMES_ENV = "BETTY_HELD_NAMES_FILE"
HELD_NAMES_DEFAULT = (
    Path(__file__).resolve().parents[3]
    / "frontend"
    / "src"
    / "lib"
    / "betty"
    / "account-vision-held-copy.rows.json"
)

RowKind = Literal["observation", "finding", "brief"]
PrivacyRule = Literal["evidence_missing", "count_missing", "held_name"]

COUNT_FIELD = "n"
VALUE_FIELDS = ("raw_value", "figure")
EVIDENCE_GROUPS: tuple[tuple[str, str], ...] = (
    ("source_url", "binding_key"),
    ("retrieved_at", "exported_at"),
    ("content_sha256", "checksum_sha256"),
)


class ResearchGuardError(AppException):
    message = "The research guard could not review these rows"
    code = "RESEARCH_GUARD_ERROR"
    status_code = 500


@dataclass(frozen=True)
class Review:
    """The verdict for one row. `row` is the storable form, or None when the row is blocked."""

    privacy_status: Literal["pass", "block"]
    privacy_rule: PrivacyRule | None
    row: dict[str, object] | None


def default_held_names_path() -> Path:
    override = os.environ.get(HELD_NAMES_ENV)
    return Path(override) if override else HELD_NAMES_DEFAULT


def load_held_names(path: Path | None = None) -> tuple[str, ...]:
    """Read the held names from the `names` key of the held-copy rows file.

    Raises ResearchGuardError when the file is missing, unreadable or malformed. The
    error names the file, never its contents.
    """
    source = path or default_held_names_path()
    try:
        data: object = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ResearchGuardError(
            "The held-name list could not be read",
            details={"source": source.name, "error": type(exc).__name__},
        ) from None
    names = data.get("names") if isinstance(data, dict) else None
    if not isinstance(names, list) or not names or not all(_is_text(n) for n in names):
        raise ResearchGuardError("The held-name list is malformed", details={"source": source.name})
    return tuple(_normalise(name) for name in names if isinstance(name, str))


def review_rows(
    rows: Sequence[Mapping[str, object]], *, kind: RowKind, held_names: Sequence[str]
) -> list[Review]:
    """Apply the evidence check, the privacy floor and the held-name scan to each row, in order."""
    pattern = _held_pattern(held_names)
    return [_review_one(row, kind, pattern) for row in rows]


def guarded_publish(
    rows: Sequence[Mapping[str, object]], *, kind: RowKind, held_names: Sequence[str]
) -> list[dict[str, object]]:
    """The storable form of every row that passes. An exception means nothing may be published."""
    return [
        review.row
        for review in review_rows(rows, kind=kind, held_names=held_names)
        if review.privacy_status == "pass" and review.row is not None
    ]


def _review_one(row: object, kind: RowKind, pattern: re.Pattern[str]) -> Review:
    if not isinstance(row, Mapping):
        raise ResearchGuardError("A research row must be a mapping")
    if _missing_evidence(row, kind):
        return Review("block", "evidence_missing", None)
    if kind != "brief" and not _is_count(row.get(COUNT_FIELD)):
        return Review("block", "count_missing", None)
    if any(pattern.search(_normalise(text)) for _, text in _texts(row, "")):
        return Review("block", "held_name", None)
    return Review("pass", None, _apply_floor(row, kind))


def _missing_evidence(row: Mapping[str, object], kind: RowKind) -> bool:
    if kind == "brief":
        return False
    if any(not any(_is_filled(row.get(field)) for field in group) for group in EVIDENCE_GROUPS):
        return True
    if kind == "finding":
        ids = row.get("observation_ids")
        return not (isinstance(ids, list) and ids and all(_is_filled(i) for i in ids))
    return False


def _apply_floor(row: Mapping[str, object], kind: RowKind) -> dict[str, object]:
    out = dict(row)
    if kind == "brief":
        return out
    if _count_value(row) < PRIVACY_FLOOR:
        for field in VALUE_FIELDS:
            if field in out:
                out[field] = None
        out[COUNT_FIELD] = None
        out["figure_status"] = "withheld"
    else:
        out["figure_status"] = "value"
    return out


def _count_value(row: Mapping[str, object]) -> int:
    count = row[COUNT_FIELD]
    if not isinstance(count, int):
        raise ResearchGuardError("A count is required before the privacy floor applies")
    return count


def _held_pattern(held_names: Sequence[str]) -> re.Pattern[str]:
    names = [_normalise(name) for name in held_names if _is_text(name)]
    if not names or len(names) != len(held_names):
        raise ResearchGuardError("No usable held names were loaded; refusing to review")
    alternation = "|".join(re.escape(name) for name in sorted(names, key=len, reverse=True))
    # Letters and digits on either side break the match, as the frontend's wholeWord does.
    return re.compile(rf"(?<![^\W_])(?:{alternation})(?![^\W_])", re.IGNORECASE)


def _texts(node: object, path: str) -> Iterator[tuple[str, str]]:
    if isinstance(node, str):
        yield path, node
    elif isinstance(node, Mapping):
        for key, value in node.items():
            yield from _texts(value, f"{path}.{key}" if path else str(key))
    elif isinstance(node, list | tuple):
        for index, value in enumerate(node):
            yield from _texts(value, f"{path}[{index}]")


def _normalise(text: str) -> str:
    return " ".join(text.split())


def _is_text(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _is_filled(value: object) -> bool:
    return _is_text(value) or (isinstance(value, int) and not isinstance(value, bool))


def _is_count(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0
