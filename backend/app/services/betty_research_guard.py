"""Privacy floor, held-name scan and evidence check for Betty research rows.

Workflow code nodes call `publish_research_rows` before a research row is stored for
publishing. It loads the held names server-side and returns only the rows that pass.
Any failure raises `ResearchGuardError`, so a caller that gets an exception publishes
nothing. A held name is never echoed in a message, a detail or a log line.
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
HELD_COPY_ENV = "BETTY_HELD_NAMES_FILE"
HELD_SINGAPORE_ENV = "BETTY_HELD_SINGAPORE_ROWS_FILE"
_BETTY_LIB = Path(__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "betty"
HELD_COPY_DEFAULT = _BETTY_LIB / "account-vision-held-copy.rows.json"
HELD_SINGAPORE_DEFAULT = _BETTY_LIB / "account-vision-singapore.rows.json"
_ROLE_KEYS = ("advisory", "localIt", "globalIt", "price")
_LIST_SPLIT = re.compile(r",\s*")
_PARENTHETICAL = re.compile(r"\s*\(.*?\)")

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


def load_held_names(
    held_copy_path: Path | None = None, singapore_path: Path | None = None
) -> tuple[str, ...]:
    """Every held name, derived the way the frontend's `heldNames()` derives them.

    The set is the `names` key of the held-copy rows file, plus the demand account
    names, the rival account names and the rival role names (parentheticals removed,
    comma-split) from the Singapore rows file. Paths default to the frontend files,
    or to BETTY_HELD_NAMES_FILE and BETTY_HELD_SINGAPORE_ROWS_FILE.

    Raises ResearchGuardError when either file is missing, unreadable or malformed.
    An error names a file, never a name from it.
    """
    copy_source = held_copy_path or _override(HELD_COPY_ENV, HELD_COPY_DEFAULT)
    singapore_source = singapore_path or _override(HELD_SINGAPORE_ENV, HELD_SINGAPORE_DEFAULT)
    names = [
        *_copy_names(_read_json(copy_source), copy_source),
        *_singapore_names(_read_json(singapore_source), singapore_source),
    ]
    unique = tuple(dict.fromkeys(_normalise(name) for name in names if _is_text(name)))
    if not unique:
        raise _malformed(copy_source)
    return unique


def publish_research_rows(
    rows: Sequence[Mapping[str, object]],
    *,
    kind: RowKind,
    held_copy_path: Path | None = None,
    singapore_path: Path | None = None,
) -> list[dict[str, object]]:
    """Load the held names server-side and return the storable rows that pass the guard."""
    held_names = load_held_names(held_copy_path, singapore_path)
    return guarded_publish(rows, kind=kind, held_names=held_names)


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


def _override(env: str, default: Path) -> Path:
    value = os.environ.get(env)
    return Path(value) if value else default


def _read_json(source: Path) -> object:
    try:
        return json.loads(source.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ResearchGuardError(
            "A held-name source could not be read",
            details={"source": source.name, "error": type(exc).__name__},
        ) from None


def _malformed(source: Path) -> ResearchGuardError:
    return ResearchGuardError("A held-name source is malformed", details={"source": source.name})


def _copy_names(data: object, source: Path) -> list[str]:
    names = data.get("names") if isinstance(data, dict) else None
    if not isinstance(names, list) or not names or not all(_is_text(n) for n in names):
        raise _malformed(source)
    return [name for name in names if isinstance(name, str)]


def _singapore_names(data: object, source: Path) -> list[str]:
    singapore = data.get("singapore") if isinstance(data, dict) else None
    demand = singapore.get("demand") if isinstance(singapore, dict) else None
    positioning = singapore.get("positioning") if isinstance(singapore, dict) else None
    accounts = demand.get("accounts") if isinstance(demand, dict) else None
    rivals = positioning.get("rivals") if isinstance(positioning, dict) else None
    if not isinstance(accounts, list) or not isinstance(rivals, list):
        raise _malformed(source)
    names: list[str] = []
    for account in accounts:
        name = account.get("name") if isinstance(account, dict) else None
        if not isinstance(name, str):
            raise _malformed(source)
        names.extend(_split_list(name))
    for rival in rivals:
        rival_name = rival.get("account") if isinstance(rival, dict) else None
        if not isinstance(rival_name, str):
            raise _malformed(source)
        names.append(rival_name)
        for key in _ROLE_KEYS:
            role = rival.get(key)
            if role is None:
                continue
            if not isinstance(role, str):
                raise _malformed(source)
            names.extend(_split_list(_PARENTHETICAL.sub("", role)))
    return names


def _split_list(text: str) -> list[str]:
    return [part for part in _LIST_SPLIT.split(text) if _is_text(part)]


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
        return not _observation_ids_present(row.get("observation_ids"))
    return False


def _observation_ids_present(value: object) -> bool:
    """A non-empty list of IDs, or a JSON-encoded list of them (the table stores long_text).

    Anything else, including malformed JSON, is not evidence.
    """
    ids: object = value
    if isinstance(value, str):
        try:
            ids = json.loads(value)
        except ValueError:
            return False
    return isinstance(ids, list) and bool(ids) and all(_is_filled(i) for i in ids)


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
