"""Privacy floor, held-name scan and evidence check for Betty research rows.

Workflow code nodes call `publish_research_rows` before a research row is stored for
publishing. It loads the held names server-side and returns only the rows that pass.
Any failure raises `ResearchGuardError`, so a caller that gets an exception publishes
nothing. A held name is never echoed in a message, a detail or a log line.

A row is checked in this order, and the first failing rule blocks it:
held names (values and keys), the field allowlist and value shapes, the evidence
check, the count, and small counts in free text. A row that passes is returned with
its value fields nulled when its count is under the floor.
"""

import json
import os
import re
import unicodedata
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
_TOKEN = re.compile(r"[^\W\d_]+|\d+")
# A squashed name shorter than this is matched only as a whole word, to limit false blocks.
_SQUASHED_MIN = 6

RowKind = Literal["observation", "finding", "brief"]
PrivacyRule = Literal[
    "unknown_field", "evidence_missing", "count_missing", "held_name", "small_count_text"
]

COUNT_FIELD = "n"
VALUE_FIELDS = ("raw_value", "figure")
EVIDENCE_FIELDS = frozenset(
    {
        "source_url",
        "binding_key",
        "retrieved_at",
        "exported_at",
        "content_sha256",
        "checksum_sha256",
    }
)
EVIDENCE_GROUPS: tuple[tuple[str, str], ...] = (
    ("source_url", "binding_key"),
    ("retrieved_at", "exported_at"),
    ("content_sha256", "checksum_sha256"),
)
LIST_FIELDS = frozenset({"observation_ids", "finding_ids"})
# Explicit allowlist of input fields per table. Guard-owned fields are not inputs. Derived
# values (share, total, pct, numerator, denominator, ...) are not allowlisted, so a row
# carrying one is blocked, which is stricter than withholding it.
PUBLISHABLE_FIELDS: dict[RowKind, frozenset[str]] = {
    "observation": frozenset(
        {"source_group", "collected_on", "country", "metric", COUNT_FIELD, *VALUE_FIELDS}
    )
    | EVIDENCE_FIELDS,
    "finding": frozenset(
        {"claim", "figure", COUNT_FIELD, "observation_ids", "status", "check_status", "check_note"}
    )
    | EVIDENCE_FIELDS,
    "brief": frozenset({"brief_date", "source_group", "summary", "finding_ids", "status"}),
}
_SMALL_TOKENS = frozenset({"0", "1", "2", "3", "4", "zero", "one", "two", "three", "four"})
COUNT_NOUNS = frozenset(
    {
        "people",
        "person",
        "posting",
        "postings",
        "job",
        "jobs",
        "role",
        "roles",
        "employer",
        "employers",
        "company",
        "companies",
        "hire",
        "hires",
        "vacancy",
        "vacancies",
        "respondent",
        "respondents",
        "case",
        "cases",
        "worker",
        "workers",
    }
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


@dataclass(frozen=True)
class _HeldMatcher:
    word: re.Pattern[str]
    squashed: tuple[str, ...]

    def mentions(self, text: str) -> bool:
        folded = _fold(text)
        if self.word.search(folded):
            return True
        flat = folded.replace(" ", "")
        return any(name in flat for name in self.squashed)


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
    """Apply every rule to each row, in order, and return one verdict per row."""
    matcher = _held_matcher(held_names)
    return [_review_one(row, kind, matcher) for row in rows]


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


def _review_one(row: object, kind: RowKind, matcher: _HeldMatcher) -> Review:
    if not isinstance(row, Mapping):
        raise ResearchGuardError("A research row must be a mapping")
    if any(matcher.mentions(text) for text in _strings(row)):
        return Review("block", "held_name", None)
    if _unknown_shape(row, kind):
        return Review("block", "unknown_field", None)
    if kind != "brief" and _missing_evidence(row, kind):
        return Review("block", "evidence_missing", None)
    if kind != "brief" and not _is_count(row.get(COUNT_FIELD)):
        return Review("block", "count_missing", None)
    if _small_count_in_text(row):
        return Review("block", "small_count_text", None)
    return Review("pass", None, _apply_floor(row, kind))


def _strings(node: object) -> Iterator[str]:
    """Every string in a row, keys included."""
    if isinstance(node, str):
        yield node
    elif isinstance(node, Mapping):
        for key, value in node.items():
            yield str(key)
            yield from _strings(value)
    elif isinstance(node, list | tuple):
        for value in node:
            yield from _strings(value)


def _unknown_shape(row: Mapping[str, object], kind: RowKind) -> bool:
    allowed = PUBLISHABLE_FIELDS[kind]
    for key, value in row.items():
        if key not in allowed:
            return True
        if isinstance(value, list | tuple):
            if key not in LIST_FIELDS or not all(_is_scalar(item) for item in value):
                return True
        elif not _is_scalar(value):
            return True
    return False


def _missing_evidence(row: Mapping[str, object], kind: RowKind) -> bool:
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


def _small_count_in_text(row: Mapping[str, object]) -> bool:
    return any(
        _has_small_count(value)
        for key, value in row.items()
        if isinstance(value, str) and key not in EVIDENCE_FIELDS and key not in LIST_FIELDS
    )


def _has_small_count(text: str) -> bool:
    """A standalone 0 to 4, as a digit or a word, with a count noun within 3 tokens after or 2 before."""
    tokens = _TOKEN.findall(_fold(text))
    for index, token in enumerate(tokens):
        if token not in _SMALL_TOKENS:
            continue
        window = tokens[max(0, index - 2) : index] + tokens[index + 1 : index + 4]
        if any(word in COUNT_NOUNS for word in window):
            return True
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


def _held_matcher(held_names: Sequence[str]) -> _HeldMatcher:
    folded = [_fold(name) for name in held_names if _is_text(name)]
    if not folded or len(folded) != len(held_names) or not all(folded):
        raise ResearchGuardError("No usable held names were loaded; refusing to review")
    alternation = "|".join(re.escape(name) for name in sorted(set(folded), key=len, reverse=True))
    squashed = tuple(
        sorted(
            {
                name.replace(" ", "")
                for name in folded
                if len(name.replace(" ", "")) >= _SQUASHED_MIN
            }
        )
    )
    return _HeldMatcher(re.compile(rf"(?<!\S)(?:{alternation})(?!\S)"), squashed)


def _fold(text: str) -> str:
    """NFKC, no format or control characters, casefolded, every non-letter and non-digit a space."""
    kept = "".join(
        ch
        for ch in unicodedata.normalize("NFKC", text)
        if unicodedata.category(ch) not in ("Cf", "Cc")
    )
    return " ".join(re.sub(r"[\W_]+", " ", kept.casefold()).split())


def _normalise(text: str) -> str:
    return " ".join(text.split())


def _is_text(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _is_filled(value: object) -> bool:
    return _is_text(value) or (isinstance(value, int) and not isinstance(value, bool))


def _is_scalar(value: object) -> bool:
    return value is None or isinstance(value, str | int | float | bool)


def _is_count(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0
