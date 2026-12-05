"""Privacy floor, held-name scan and format checks for Betty research rows.

Workflow code nodes call `publish_research_rows` before a research row is stored for
publishing. It loads the held names and source hosts server-side and returns only the
rows that pass. Any failure raises `ResearchGuardError`, so a caller that gets an
exception publishes nothing. A held name is never echoed in a message, a detail or a
log line.

The design, in one place:

- Figures live only in structured fields (`raw_value`, `figure`, `n`, `base_n`, `unit`,
  the period fields). Every row needs an integer numerator `n` of at least 5, or it is
  withheld. `base_n` is an input only and is not a published field. For percent and ratio
  rows the base can be inferred from `n` and the figure to the figure's precision; the
  complement floor keeps the inferred complement at or above the floor, within the stated
  tolerance. It is
  accepted only with a percent or ratio unit (any other unit withholds the row), must be
  an integer from 5 to 10^9, and its complement `base_n - n` must be at least 5. A count,
  unit-less or currency value under 5 withholds the row. A percent or ratio row needs a
  valid base, with or without a figure. A withheld row publishes a minimal set only: its
  opaque row ID, figure_status, withheld_reason, the table enums and a date-only
  retrieval day. Its digests, binding key, source URL, free text, ID lists, `n` and
  `base_n` are checked and then dropped.
- Writer-controlled date and month fields (`collected_on`, `as_of_month`, `brief_date`,
  the period fields) and `row_id` are not checked against the source. The writer must
  stamp them server-side, for example `as_of_month` set to the month of collection, not a
  source-chosen month. This is a precondition of the design, not a guarantee of the guard.
- Every row carries an opaque row ID (32 to 64 hex characters or a UUID). Every other
  field is checked by an allowlist and a strict format, on every row, withheld rows
  included. Source URLs must be https, with no port or userinfo and a host from the
  configured allowlist. Observation IDs and digests are hex or UUID.
- Free text (claim, summary, check note, metric, source group) may contain no quantity
  at all: no numeral of any script, no percent sign, no spelled-out number or quantity
  word, no doubled or -fold form, and no standalone uppercase Roman numeral of two or
  more letters. Dates and periods go in structured fields, never in text.
- A brief may cite only findings that are verified, passing and not withheld.
- Held names are matched on the text as written and on a confusables-folded skeleton,
  after mixed-script tokens (Latin with Cyrillic or Greek) are blocked. Filler and
  ignorable characters are removed before matching. A spaced-out name matches only
  when consecutive tokens join to exactly the name.

Free-text detection is a heuristic backstop, not a proof: a quantity written in a form
this module does not know can pass, and the known limit for other languages stands.
The cross-checker and privacy reviewer workflows are the second line and must still
read the text. Over-blocking is intended.
"""

import datetime as dt
import decimal
import functools
import itertools
import json
import math
import os
import re
import unicodedata
import urllib.parse
from collections.abc import Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, TypeGuard

from app.core.exceptions import AppException

PRIVACY_FLOOR = 5
HELD_COPY_ENV = "BETTY_HELD_NAMES_FILE"
HELD_SINGAPORE_ENV = "BETTY_HELD_SINGAPORE_ROWS_FILE"
SOURCE_HOSTS_ENV = "BETTY_RESEARCH_SOURCE_HOSTS"
# Packaged copies of the frontend held-name sources; the backend image and wheel ship them.
_HELD_NAMES_DIR = Path(__file__).resolve().parent / "betty_held_names"
HELD_COPY_DEFAULT = _HELD_NAMES_DIR / "account-vision-held-copy.rows.json"
HELD_SINGAPORE_DEFAULT = _HELD_NAMES_DIR / "account-vision-singapore.rows.json"
_ROLE_KEYS = ("advisory", "localIt", "globalIt", "price")
_LIST_SPLIT = re.compile(r",\s*")
_PARENTHETICAL = re.compile(r"\s*\(.*?\)")
_WORD = re.compile(r"[^\W\d_]+")
_ROMAN = re.compile(r"M{0,4}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})")
# A held name whose squashed form is shorter than this is matched as a whole word only.
_SPACED_MIN = 3
# A held name of four characters or more also matches glued to letters ("NameCorp").
# A name of four or five characters glues only to four more letters at most; a name of six
# or more glues to any letters. Shorter names match only as whole tokens.
_GLUED_MIN = 4
_GLUED_LONG = 6
_GLUED_EXTRA = 4
_WINDOW_MAX = 16
SOURCE_PATHS_ENV = "BETTY_RESEARCH_SOURCE_PATHS"
COUNTRIES_ENV = "BETTY_RESEARCH_COUNTRIES"
BINDING_PREFIXES_ENV = "BETTY_RESEARCH_BINDING_PREFIXES"
_DEFAULT_COUNTRIES = "SG,TH,ID,MY,VN,PH,HK,IN,AU,JP,CN,KR,US,GB"
_DEFAULT_BINDING_PREFIXES = "SG,TH"
# A list of observation or finding IDs is published only at this length or more.
ID_PUBLISH_MIN = 5
# Rate units need a base count of at least the floor; currency needs no base.
RATE_UNITS = frozenset({"percent", "ratio"})
# base_n is an input only: it is validated, never published. Guard outputs are not inputs.
INPUT_ONLY_FIELDS = frozenset({"base_n"})
GUARD_OUTPUT_FIELDS = frozenset({"figure_status", "withheld_reason", "privacy_status"})
_NAME_SUFFIX = r"(?:e?s|\s+s)?"
_FILLERS = frozenset({"\u115f", "\u1160", "\u3164", "\uffa0", "\u0640", "\u180e"})
_FOLD_DROPPED = frozenset({"Cf", "Cc", "Mn", "Mc", "Me"})
_PERCENT_SIGNS = frozenset({"%", "\u066a", "\u2030", "\u2031", "\uff05"})
_YEAR_MIN = 2000
_YEAR_MAX = 2100

FINDING_STATUS = frozenset({"draft", "verified", "disputed"})
BRIEF_STATUS = frozenset({"draft", "published"})
CHECK_STATUS = frozenset({"pending", "verified", "disputed"})
FIGURE_STATUS = frozenset({"value", "withheld"})
PRIVACY_STATUS = frozenset({"pass", "block"})
WITHHELD_REASONS = frozenset({"small_count"})

RowKind = Literal["observation", "finding", "brief"]
PrivacyRule = Literal[
    "unknown_field",
    "strict_format",
    "evidence_missing",
    "held_name",
    "non_latin_text",
    "unexpected_character",
    "mixed_script",
    "quantity_in_text",
    "unverified_finding",
    "withheld_finding",
]
PRIVACY_RULES: tuple[PrivacyRule, ...] = (
    "unknown_field",
    "strict_format",
    "evidence_missing",
    "held_name",
    "non_latin_text",
    "unexpected_character",
    "mixed_script",
    "quantity_in_text",
    "unverified_finding",
    "withheld_finding",
)

COUNT_FIELD = "n"
VALUE_FIELDS = ("raw_value", "figure")
FREE_TEXT_FIELDS = frozenset({"claim", "summary", "check_note", "metric", "source_group"})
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
# Units are presentation only; the guard checks n and base_n (see _withheld_by_floor).
# count: an integer count. percent: per 100. ratio: per 1. currency: money.
UNIT_VALUES = frozenset({"count", "percent", "ratio", "currency"})
# The fields a withheld row publishes. Retrieval is published as a date only.
WITHHELD_PUBLISH = frozenset({"row_id", "status", "check_status", "retrieved_at", "exported_at"})
# Fields that are checked on every row, withheld rows included, before anything is dropped.
WITHHELD_KEEP = frozenset(
    {
        "row_id",
        "status",
        "check_status",
        "retrieved_at",
        "exported_at",
        "content_sha256",
        "checksum_sha256",
        "observation_ids",
    }
)
LIST_FIELDS = frozenset({"observation_ids", "finding_ids"})
# Fields checked on every row before a withheld row drops anything.
ALWAYS_VALIDATED = frozenset(WITHHELD_KEEP | EVIDENCE_FIELDS | set(VALUE_FIELDS) | {"unit"})

# Whole tokens that name a quantity in free text.
QUANTITY_WORDS = frozenset(
    {
        "zero",
        "nil",
        "none",
        "nobody",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
        "twenty",
        "thirty",
        "forty",
        "fifty",
        "sixty",
        "seventy",
        "eighty",
        "ninety",
        "tens",
        "hundred",
        "hundreds",
        "thousand",
        "thousands",
        "million",
        "millions",
        "billion",
        "billions",
        "trillion",
        "trillions",
        "dozen",
        "dozens",
        "single",
        "singles",
        "pair",
        "pairs",
        "couple",
        "couples",
        "trio",
        "few",
        "fewer",
        "handful",
        "handfuls",
        "several",
        "numerous",
        "tiny",
        "many",
        "most",
        "majority",
        "minority",
        "half",
        "halves",
        "double",
        "doubles",
        "doubled",
        "triple",
        "triples",
        "tripled",
        "twice",
        "once",
        "both",
        "either",
        "neither",
        "percent",
        "percentage",
        "per",
        "cent",
        "cents",
        "fraction",
        "ratio",
        "third",
        "thirds",
        "fourth",
        "fourths",
        "fifth",
        "fifths",
        "sixth",
        "sixths",
        "seventh",
        "sevenths",
        "eighth",
        "eighths",
        "ninth",
        "ninths",
        "tenth",
        "tenths",
        "quarter",
        "quarters",
        "quartile",
        "quartiles",
        "decile",
        "deciles",
        "percentile",
        "percentiles",
        "score",
        "scores",
        "myriad",
        "myriads",
        "gross",
        "thrice",
        "bp",
        "bps",
        "lone",
        "sole",
        "solo",
        "duo",
        "brace",
        "twain",
        "nought",
        "zip",
        "nada",
        "decade",
        "century",
        "grand",
        "dyad",
        "triad",
        "triplet",
        "twosome",
        "octuple",
        "decuple",
        "tenner",
        "pct",
        "ppt",
        "permille",
        "duet",
        "duets",
        "quartet",
        "quartets",
        "quintet",
        "quintets",
        "sextet",
        "sextets",
        "septet",
        "septets",
        "octet",
        "octets",
        "tetrad",
        "tetrads",
        "pentad",
        "pentads",
        "hexad",
        "hexads",
        "septuple",
        "septuples",
        "couplet",
        "couplets",
        "quadrillion",
        "quadrillions",
        "quintillion",
        "quintillions",
        "sextillion",
        "sextillions",
        "octillion",
        "octillions",
        "nonillion",
        "nonillions",
        "decillion",
        "decillions",
    }
)
# Prefixes of multiplier words (quadruple, quintuple, sextuple and their forms).
_QUANTITY_PREFIXES = ("quadru", "quintu", "sextu")
# Lowercase tokens that are valid Roman numerals but are common words in briefs.
_COMMON_ROMAN_WORDS = frozenset({"mix", "mi", "di", "li", "vi", "xi", "cd", "cm", "dc", "mm", "cc"})
_ROMAN_UPPER_LETTERS = frozenset("IVXLCDM")
_ROMAN_LOWER_LETTERS = frozenset("ivxlcdm")
# Number words whose stem closes a -fold form (twofold, tenfold, threefold).
_NUMBER_STEMS = frozenset(
    {
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
        "twenty",
        "thirty",
        "forty",
        "fifty",
        "sixty",
        "seventy",
        "eighty",
        "ninety",
        "hundred",
        "thousand",
        "million",
        "billion",
    }
)
# Stems searched inside binding keys and URL paths, where a number can hide in a token.
_SPELLED_STEMS = tuple(
    sorted(
        {word for word in _NUMBER_STEMS if len(word) >= 4}
        | {"half", "twice", "percent", "double", "triple", "dozen", "tens"}
    )
)
# Lookalike letters from Cyrillic and Greek, mapped to the Latin letter they resemble.
CONFUSABLES: dict[str, str] = {
    "\u0430": "a",
    "\u0435": "e",
    "\u043e": "o",
    "\u0440": "p",
    "\u0441": "c",
    "\u0445": "x",
    "\u0443": "y",
    "\u0456": "i",
    "\u0458": "j",
    "\u0455": "s",
    "\u04bb": "h",
    "\u0501": "d",
    "\u0475": "v",
    "\u051b": "q",
    "\u051d": "w",
    "\u0410": "A",
    "\u0412": "B",
    "\u0415": "E",
    "\u041a": "K",
    "\u041c": "M",
    "\u041d": "H",
    "\u041e": "O",
    "\u0420": "P",
    "\u0421": "C",
    "\u0422": "T",
    "\u0425": "X",
    "\u0423": "Y",
    "\u0405": "S",
    "\u0406": "I",
    "\u0408": "J",
    "\u03bf": "o",
    "\u03b1": "a",
    "\u03bd": "v",
    "\u03c1": "p",
    "\u03c4": "t",
    "\u03b9": "i",
    "\u03ba": "k",
    "\u03c7": "x",
    "\u03b5": "e",
    "\u03c5": "u",
    "\u0391": "A",
    "\u0392": "B",
    "\u0395": "E",
    "\u0396": "Z",
    "\u0397": "H",
    "\u0399": "I",
    "\u039a": "K",
    "\u039c": "M",
    "\u039d": "N",
    "\u039f": "O",
    "\u03a1": "P",
    "\u03a4": "T",
    "\u03a5": "Y",
    "\u03a7": "X",
}
_LATIN_LOOKALIKES: tuple[tuple[int, str], ...] = (
    (0x0131, "i"), (0x0585, "o"), (0x0261, "g"), (0x2113, "l"), (0x0280, "r"),
    (0x0251, "a"), (0x026A, "i"), (0x1D00, "a"), (0x1D04, "c"), (0x1D05, "d"),
    (0x1D07, "e"), (0x1D0A, "j"), (0x1D0B, "k"), (0x1D0D, "m"), (0x1D0E, "n"),
    (0x1D0F, "o"), (0x1D18, "p"), (0x1D1B, "t"), (0x1D1C, "u"), (0x1D20, "v"),
    (0x1D21, "w"), (0x1D22, "z"), (0x028F, "y"), (0x0275, "o"), (0x0254, "c"),
    (0x01C0, "l"), (0x2110, "i"), (0x2111, "i"), (0x0186, "o"), (0x0250, "a"),
    (0x0263, "y"), (0x0266, "h"), (0x0127, "h"), (0x0142, "l"), (0x00F8, "o"),
    (0x0111, "d"), (0x0167, "t"), (0x0180, "b"), (0x0253, "b"), (0x0257, "d"),
    (0x0199, "k"), (0x01AD, "t"), (0x0221, "d"), (0x0237, "j"), (0x0271, "m"),
    (0x0272, "n"), (0x0273, "n"), (0x0274, "n"), (0x0279, "r"), (0x027E, "r"),
    (0x0289, "u"), (0x028B, "v"),
    (0x13A0, "d"), (0x13AC, "e"), (0x13DA, "s"), (0x13C0, "g"), (0x13B3, "w"),
    (0x0578, "n"), (0x057D, "u"), (0x0570, "h"),
    (0x10D0, "a"), (0x10DD, "o"),
)  # fmt: skip
CONFUSABLES.update({chr(code): letter for code, letter in _LATIN_LOOKALIKES})
_ALT_CONFUSABLES: dict[str, str] = {**CONFUSABLES, "\u03bd": "n"}
ENUM_RULES: dict[RowKind, dict[str, frozenset[str]]] = {
    "observation": {"withheld_reason": WITHHELD_REASONS, "unit": UNIT_VALUES},
    "finding": {
        "status": FINDING_STATUS,
        "check_status": CHECK_STATUS,
        "withheld_reason": WITHHELD_REASONS,
        "unit": UNIT_VALUES,
    },
    "brief": {"status": BRIEF_STATUS},
}
# Explicit allowlist of input fields per table. Guard-owned fields are not inputs. Derived
# values (share, total, pct, numerator, denominator, ...) are not allowlisted.
_COMMON_FIELDS = frozenset({"row_id"}) | EVIDENCE_FIELDS
PUBLISHABLE_FIELDS: dict[RowKind, frozenset[str]] = {
    "observation": frozenset(
        {
            "source_group",
            "collected_on",
            "country",
            "metric",
            "as_of_month",
            "period_start",
            "period_end",
            COUNT_FIELD,
            "unit",
            "base_n",
            *VALUE_FIELDS,
        }
    )
    | _COMMON_FIELDS,
    "finding": frozenset(
        {
            "claim",
            *VALUE_FIELDS,
            COUNT_FIELD,
            "unit",
            "base_n",
            "observation_ids",
            "status",
            "check_status",
            "check_note",
            "period_start",
            "period_end",
        }
    )
    | _COMMON_FIELDS,
    "brief": frozenset(
        {"brief_date", "source_group", "summary", "finding_ids", "status", "row_id"}
    ),
}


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
    squashed: frozenset[str]
    glued: frozenset[str]
    longest: int

    def mentions(self, text: str) -> bool:
        for folded in {_fold(text), _fold(_skeleton(text))}:
            if self.word.search(folded):
                return True
            tokens = folded.split()
            if _window_match(tokens, self.squashed, self.longest):
                return True
            if any(_glued(name, token) for token in tokens for name in self.glued):
                return True
        return False


def _fail_closed[**P, R](func: Callable[P, R]) -> Callable[P, R]:
    """Turn every unexpected error at a public entry point into ResearchGuardError."""

    @functools.wraps(func)
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return func(*args, **kwargs)
        except ResearchGuardError:
            raise
        except Exception as exc:
            raise ResearchGuardError(
                "The research guard could not review these rows",
                details={"error": type(exc).__name__},
            ) from None

    return wrapper


def configured_countries() -> tuple[str, ...]:
    """The country codes a row may carry, from COUNTRIES_ENV (default: the Betty markets)."""
    return _csv_env(COUNTRIES_ENV, _DEFAULT_COUNTRIES)


def configured_binding_prefixes() -> tuple[str, ...]:
    """The market prefixes a binding key may start with, from BINDING_PREFIXES_ENV."""
    return _csv_env(BINDING_PREFIXES_ENV, _DEFAULT_BINDING_PREFIXES)


def _csv_env(env: str, default: str) -> tuple[str, ...]:
    raw = os.environ.get(env) or default
    return tuple(part.strip().upper() for part in raw.split(",") if part.strip())


def configured_source_paths() -> tuple[str, ...]:
    """Optional path prefixes that counted-row URLs must start with, from SOURCE_PATHS_ENV."""
    raw = os.environ.get(SOURCE_PATHS_ENV, "")
    return tuple(path.strip() for path in raw.split(",") if path.strip())


def configured_source_hosts() -> tuple[str, ...]:
    """The https hosts research sources may use, from SOURCE_HOSTS_ENV (comma separated)."""
    raw = os.environ.get(SOURCE_HOSTS_ENV, "")
    return tuple(host.strip().lower() for host in raw.split(",") if host.strip())


@_fail_closed
def load_held_names(
    held_copy_path: Path | None = None, singapore_path: Path | None = None
) -> tuple[str, ...]:
    """Every held name, derived the way the frontend's `heldNames()` derives them.

    The set is the `names` key of the held-copy rows file, plus the demand account
    names, the rival account names and the rival role names. The Singapore file
    supplies the last three, once parentheticals are removed and lists are split.
    Paths default to the frontend files and can be replaced through the environment
    variables named in HELD_COPY_ENV and HELD_SINGAPORE_ENV.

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


@_fail_closed
def publish_research_rows(
    rows: Sequence[Mapping[str, object]],
    *,
    kind: RowKind,
    findings_by_id: Mapping[str, Mapping[str, object]] | None = None,
    held_copy_path: Path | None = None,
    singapore_path: Path | None = None,
    source_hosts: Sequence[str] | None = None,
    batch_group_keys: Sequence[str] | None = None,
) -> list[dict[str, object]]:
    """Load the held names server-side and return the storable rows that pass the guard."""
    held_names = load_held_names(held_copy_path, singapore_path)
    return guarded_publish(
        rows,
        kind=kind,
        held_names=held_names,
        findings_by_id=findings_by_id,
        source_hosts=source_hosts,
        batch_group_keys=batch_group_keys,
    )


@_fail_closed
def review_rows(
    rows: Sequence[Mapping[str, object]],
    *,
    kind: RowKind,
    held_names: Sequence[str],
    findings_by_id: Mapping[str, Mapping[str, object]] | None = None,
    source_hosts: Sequence[str] | None = None,
) -> list[Review]:
    """Apply every rule to each row, in order, and return one verdict per row.

    `findings_by_id` maps the finding IDs of the same batch to their stored finding rows
    (as `guarded_publish` returned them). A brief needs it, so a brief can be checked.
    `source_hosts` defaults to the configured allowlist; an empty allowlist refuses.
    """
    if kind not in PUBLISHABLE_FIELDS:
        raise ResearchGuardError("Unknown research row kind")
    if kind == "brief" and findings_by_id is None:
        raise ResearchGuardError("Briefs need the stored findings of the same batch")
    hosts = _resolve_hosts(source_hosts)
    matcher = _held_matcher(held_names)
    findings = findings_by_id or {}
    return [_review_one(row, kind, matcher, findings, hosts) for row in rows]


def check_batch_differences(
    rows: Sequence[Mapping[str, object]], group_keys: Sequence[str]
) -> frozenset[int]:
    """Indexes of the rows to withhold because two published counts in one group are too close.

    The caller names the group keys (for example the metric, source and period fields).
    Rows are grouped by those values. Within a group, two valid counts that differ by less
    than the floor, and are not equal, make both rows withheld. Equal counts reveal nothing
    new and are kept. A row with no valid integer `n` takes no part.
    """
    groups: dict[tuple[str, ...], list[tuple[int, int]]] = {}
    for index, row in enumerate(rows):
        count = row.get(COUNT_FIELD)
        if not (_is_count_value(count) and count >= PRIVACY_FLOOR):
            continue
        key = tuple(repr(row.get(name)) for name in group_keys)
        groups.setdefault(key, []).append((index, count))
    flagged: set[int] = set()
    for members in groups.values():
        for position, (first, a) in enumerate(members):
            for second, b in members[position + 1 :]:
                if a != b and abs(a - b) < PRIVACY_FLOOR:
                    flagged.update((first, second))
    return frozenset(flagged)


def _withhold_batch(
    rows: Sequence[Mapping[str, object]],
    reviews: list[Review],
    kind: RowKind,
    group_keys: Sequence[str] | None,
) -> list[Review]:
    """Withhold the passing rows that the batch check flags. Withheld rows publish no count."""
    if group_keys is None:
        return reviews
    if not group_keys:
        raise ResearchGuardError("batch_group_keys must name at least one key, or be omitted")
    published = [
        review.row if review.privacy_status == "pass" and review.row is not None else {}
        for review in reviews
    ]
    flagged = check_batch_differences(published, group_keys)
    return [
        Review(privacy_status="pass", privacy_rule=None, row=_storable(rows[index], kind, True))
        if index in flagged
        else review
        for index, review in enumerate(reviews)
    ]


@_fail_closed
def guarded_publish(
    rows: Sequence[Mapping[str, object]],
    *,
    kind: RowKind,
    held_names: Sequence[str],
    findings_by_id: Mapping[str, Mapping[str, object]] | None = None,
    source_hosts: Sequence[str] | None = None,
    batch_group_keys: Sequence[str] | None = None,
) -> list[dict[str, object]]:
    """The storable form of every row that passes. An exception means nothing may be published.

    With `batch_group_keys`, rows in one group whose counts sit under the floor from each
    other are withheld (see check_batch_differences). Without them that check is off.
    """
    reviews = review_rows(
        rows,
        kind=kind,
        held_names=held_names,
        findings_by_id=findings_by_id,
        source_hosts=source_hosts,
    )
    return [
        review.row
        for review in _withhold_batch(rows, reviews, kind, batch_group_keys)
        if review.privacy_status == "pass" and review.row is not None
    ]


def _resolve_hosts(source_hosts: Sequence[str] | None) -> tuple[str, ...]:
    hosts = tuple(host.lower() for host in (source_hosts or configured_source_hosts()))
    if not hosts:
        raise ResearchGuardError("No research source hosts are configured; refusing to review")
    return hosts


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


def _review_one(
    row: object,
    kind: RowKind,
    matcher: _HeldMatcher,
    findings: Mapping[str, Mapping[str, object]],
    hosts: tuple[str, ...],
) -> Review:
    if not isinstance(row, Mapping):
        raise ResearchGuardError("A research row must be a mapping")
    texts = list(_strings(row))
    if any(_non_latin_text(text) for text in texts):
        return Review("block", "non_latin_text", None)
    if any(_mixes_scripts(text) for text in texts):
        return Review("block", "mixed_script", None)
    if any(matcher.mentions(text) for text in texts):
        return Review("block", "held_name", None)
    if _unknown_shape(row, kind):
        return Review("block", "unknown_field", None)
    if not _is_opaque_id(row.get("row_id")):
        return Review("block", "strict_format", None)
    withheld = kind != "brief" and _withheld_by_floor(row)
    if not all(
        _valid_field(key, value, kind, hosts)
        for key, value in row.items()
        if not (withheld and key not in ALWAYS_VALIDATED)
    ):
        return Review("block", "strict_format", None)
    if kind == "brief":
        refusal = _brief_refusal(row, findings)
        if refusal is not None:
            return Review("block", refusal, None)
    elif _missing_evidence(row, kind):
        return Review("block", "evidence_missing", None)
    if not withheld and _quantity_in_free_text(row):
        return Review("block", "quantity_in_text", None)
    if not withheld and any(
        _unexpected_character(row[key]) for key in FREE_TEXT_FIELDS if isinstance(row.get(key), str)
    ):
        return Review("block", "unexpected_character", None)
    return Review("pass", None, _storable(row, kind, withheld))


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


def _valid_field(key: str, value: object, kind: RowKind, hosts: tuple[str, ...]) -> bool:
    if key == "unit" and value is None:
        return True  # no unit: a count or unit-less row, decided by the floor
    enum = ENUM_RULES[kind].get(key)
    if enum is not None:
        return isinstance(value, str) and value in enum
    if value is None:
        return True
    if key == "source_url":
        return _is_https_url(value, hosts)
    if key == "base_n":
        return True  # decided by _withheld_by_floor: an invalid base withholds, never publishes
    rule = FIELD_RULES.get(key)
    return rule is not None and rule(value)


def _missing_evidence(row: Mapping[str, object], kind: RowKind) -> bool:
    if any(not any(_is_filled(row.get(field)) for field in group) for group in EVIDENCE_GROUPS):
        return True
    if kind == "finding":
        return not _observation_ids_present(row.get("observation_ids"))
    return False


def _observation_ids_present(value: object) -> bool:
    """A non-empty list of IDs, or a JSON-encoded list of them (the table stores long_text)."""
    ids = _json_list(value)
    return ids is not None and bool(ids)


def _brief_refusal(
    row: Mapping[str, object], findings: Mapping[str, Mapping[str, object]]
) -> PrivacyRule | None:
    ids = row.get("finding_ids")
    if not isinstance(ids, list) or not ids:
        return "unverified_finding"
    for ident in ids:
        state = findings.get(ident) if isinstance(ident, str) else None
        if not isinstance(state, Mapping):
            return "unverified_finding"
        if state.get("figure_status") == "withheld":
            return "withheld_finding"
        if not (
            state.get("status") == "verified"
            and state.get("privacy_status") == "pass"
            and state.get("figure_status") == "value"
        ):
            return "unverified_finding"
    return None


def _quantity_in_free_text(row: Mapping[str, object]) -> bool:
    return any(
        _has_quantity(value)
        for key, value in row.items()
        if key in FREE_TEXT_FIELDS and isinstance(value, str)
    )


def _has_quantity(text: str) -> bool:
    if any(ch in _PERCENT_SIGNS or unicodedata.numeric(ch, None) is not None for ch in text):
        return True
    clean = _clean(text)
    if any(ch in _PERCENT_SIGNS for ch in clean):
        return True
    if any(unicodedata.numeric(ch, None) is not None for ch in clean):
        return True
    if _numeral_hit(text):
        return True
    tokens = _WORD.findall(clean)
    tokens += _WORD.findall(_numeral_view(text))
    if any(
        _quantity_word(token) or _is_roman(token) or _repeated_tally(token) or token in ("V", "X")
        for token in tokens
    ):
        return True
    if any(_glued_in_prose(token) for token in tokens):
        return True
    for variant in (text, _skeleton(text), _skeleton_alt(text)):
        if _spelled_window(_fold(variant).split()):
            return True
    words = [token.casefold() for token in tokens]
    return any(a == "basis" and b in ("point", "points") for a, b in itertools.pairwise(words))


def _spelled_window(fragments: Sequence[str]) -> bool:
    """True when consecutive fragments join to a quantity word: "fi ve", "f-i-v-e", "two"."""
    for start in range(len(fragments)):
        joined = ""
        for fragment in fragments[start:]:
            joined += fragment
            if len(joined) > _WINDOW_MAX:
                break
            if _quantity_word(joined):
                return True
    return False


def _quantity_word(token: str) -> bool:
    word = token.casefold()
    if word in QUANTITY_WORDS or word.startswith(_QUANTITY_PREFIXES):
        return True
    return word.endswith("fold") and word[:-4] in _NUMBER_STEMS


def _spells_number(token: str) -> bool:
    """For keys and URL paths: a whole quantity word, or a number word inside a token."""
    word = token.casefold()
    return _quantity_word(word) or any(stem in word for stem in _SPELLED_STEMS)


def _is_roman(token: str) -> bool:
    """A Roman numeral of two or more letters, as a whole token, in any case.

    Every uppercase token made only of the numeral letters counts, valid or not (IIII,
    MIX). Any other case counts when the token is a valid numeral and not a listed common
    word (xv and XVii count, mix does not). A lone letter never counts here; a lone
    uppercase V or X is handled by the caller.
    """
    core, ordinal = _split_ordinal(token)
    if not core:
        return False
    if core.isupper():
        return set(core) <= _ROMAN_UPPER_LETTERS and (ordinal or len(core) >= 2)
    if len(core) < 2:
        return False
    lowered = core.casefold()
    if lowered in _COMMON_ROMAN_WORDS or not set(lowered) <= _ROMAN_LOWER_LETTERS:
        return False
    return _ROMAN.fullmatch(lowered.upper()) is not None


_SEPARATORS = re.compile(r"[\W_]+")
_NUMERAL_RUN_MAX = 15  # the longest numeral in _ROMAN is MMMDCCCLXXXVIII (15 letters)


def _numeral_run_blocks(text: str) -> bool:
    """True when single-letter numeral pieces, split by separators, join to a numeral.

    Pieces are the runs between separators (spaces, punctuation, underscores). A run of
    consecutive one-letter pieces made only of i v x l c d m (any case) is checked in every
    contiguous window of two or more letters. A window blocks when it is a valid Roman
    numeral or one letter repeated. A lone letter, and a letter followed by an ordinary
    word, never blocks.
    """
    run: list[str] = []
    for piece in [*_SEPARATORS.split(text), ""]:
        if len(piece) == 1 and piece.casefold() in _ROMAN_LOWER_LETTERS:
            run.append(piece.casefold())
            continue
        for start in range(len(run)):
            joined = ""
            for letter in run[start : start + _NUMERAL_RUN_MAX]:
                joined += letter
                if len(joined) >= 2 and (len(set(joined)) == 1 or _ROMAN.fullmatch(joined.upper())):
                    return True
        run = []
    return False


# Research text is Latin script only in v1. A letter counts as Latin when it sits in Basic
# Latin, Latin-1 Supplement or Latin Extended-A (U+0000 to U+017F), after NFKD and with
# combining marks dropped. Any other letter blocks the row, so no fold table is needed.
_LATIN_LETTER_LIMIT = 0x017F
_ALLOWED_PUNCTUATION = frozenset(".,;:!?'\"()-%/&\u2013\u2014\u2019\u2018\u201c\u201d")


def _base_text(text: str) -> str:
    """NFKD with combining marks, format and control characters dropped."""
    return "".join(
        ch
        for ch in unicodedata.normalize("NFKD", text)
        if unicodedata.category(ch) not in ("Mn", "Me", "Cf", "Cc")
    )


def _non_latin_text(text: str) -> bool:
    """True when any letter is outside the Latin letter blocks."""
    return any(ch.isalpha() and ord(ch) > _LATIN_LETTER_LIMIT for ch in _base_text(text))


def _unexpected_character(text: str) -> bool:
    """True when a free-text character is not a letter, digit, whitespace or allowed punctuation.

    Digits (any script) are left to the numeral checks, which block them as quantities.
    """
    return any(
        not (ch.isspace() or ch.isalpha() or ch.isnumeric() or ch in _ALLOWED_PUNCTUATION)
        for ch in _base_text(text)
    )


def _numeral_view(text: str) -> str:
    """The text with diacritics removed (NFKD, then combining marks dropped) and folded to Latin.

    The numeral checks run on this view as well as on the NFKC text, so a dotted or
    accented capital I (U+0130, U+00CD) and Cyrillic or Greek lookalikes cannot hide a run.
    """
    base = "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if unicodedata.category(ch) != "Mn"
    )
    return _skeleton(base)


def _numeral_hit(text: str) -> bool:
    """A numeral run in the text as written, or in its diacritic-free, folded view."""
    return _numeral_run_blocks(_clean(text)) or _numeral_run_blocks(_numeral_view(text))


def _repeated_tally(token: str) -> bool:
    """A whole token of two or more identical i, v or x letters (iiii, vv, IIIi).

    Only whole tokens count, so ordinary words that contain these letters pass (vivid, civil).
    """
    lowered = token.casefold()
    return len(lowered) >= 2 and len(set(lowered)) == 1 and lowered[0] in "ivx"


def _mixes_scripts(text: str) -> bool:
    """True when a token mixes Latin with any other letter script."""
    for token in _WORD.findall(_clean(text)):
        scripts = {_script(ch) for ch in token}
        if "LATIN" in scripts and len(scripts) > 1:
            return True
    return False


def _script(ch: str) -> str:
    return unicodedata.name(ch, "UNNAMED").split(" ", 1)[0]


_BASE_MAX = 10**9


def _valid_base(value: object) -> TypeGuard[int]:
    """A strict integer base of at least the floor and at most a sane maximum."""
    return _is_count_value(value) and PRIVACY_FLOOR <= value <= _BASE_MAX


def _withheld_by_floor(row: Mapping[str, object]) -> bool:
    """True when the row's figures must be withheld. Unit-agnostic for the base checks.

    The numerator `n` must be an integer of at least the floor on every row. A row with a
    `base_n` must have a percent or ratio unit (any other unit withholds it), and the base
    must be an integer from the floor to 10^9 whose complement, base - n, is at least the
    floor. The complement is checked on every row that has a base, with or without a
    figure. A percent or ratio row needs a valid base even with no figure. A value is
    checked for consistency with its numerator, or, on a count, unit-less or currency row,
    for a finite size under the floor. A unit selects the arithmetic and never relaxes a
    check.
    """
    numerator = row.get(COUNT_FIELD)
    if not (_is_count_value(numerator) and numerator >= PRIVACY_FLOOR):
        return True
    unit = row.get("unit")
    base = row.get("base_n")
    if base is not None:
        if unit not in RATE_UNITS or not _valid_base(base):
            return True
        if base - numerator < PRIVACY_FLOOR:
            return True
    elif unit in RATE_UNITS:
        return True
    numbers: list[int | float] = []
    for field in VALUE_FIELDS:
        candidate = row.get(field)
        if _is_plain_number(candidate):
            numbers.append(candidate)
    if not all(_is_finite_number(value) for value in numbers):
        return True
    if not numbers:
        return False
    if unit in RATE_UNITS:
        # A rate row reaches here only with a base: the elif above returned
        # True for a rate unit with no base, and _valid_base checked it.
        if base is None:
            return True
        return any(_inconsistent_rate(unit, value, base, numerator) for value in numbers)
    # A count, unit-less or currency row publishes at most one count-like integer: every
    # value field is absent or exactly n. Any other relation withholds the row.
    return any(value != numerator for value in numbers)


def _decimals(value: float | int) -> int:
    """The decimal places the figure carries (0 for an integer).

    A float keeps the places it prints with, so 3.0 has one place. A place the float does
    not keep (2.50 arrives as 2.5) is lost, which widens the tolerance. Keeping it needs the
    writer to send the figure with its precision, which is a schema change not made here.
    """
    if isinstance(value, int):
        return 0
    # NaN and infinities carry a non-integer exponent marker, not a place count.
    exponent = decimal.Decimal(repr(value)).as_tuple().exponent
    return max(0, -exponent) if isinstance(exponent, int) else 0


def _inconsistent_rate(unit: object, value: float, base: int, numerator: int) -> bool:
    implied = value / 100 * base if unit == "percent" else value * base
    if not math.isfinite(implied) or abs(implied) < PRIVACY_FLOOR:
        return True
    # Rounding of the stated figure only: half a unit of its last given digit, plus half a
    # count of rounding slack. A wider tolerance would let a reader pin down the base.
    tolerance = 0.5 + 0.5 * 10 ** -_decimals(value)
    return abs(implied - numerator) > tolerance


def _is_plain_number(value: object) -> TypeGuard[int | float]:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _storable(row: Mapping[str, object], kind: RowKind, withheld: bool) -> dict[str, object]:
    """The row as it may be stored. A withheld row keeps only the allowlisted minimal set."""
    if withheld:
        out: dict[str, object] = {key: row[key] for key in WITHHELD_PUBLISH if key in row}
        out["figure_status"] = "withheld"
        out["withheld_reason"] = "small_count"
        for key in ("retrieved_at", "exported_at"):
            if key in out:
                stamp = _canonical_timestamp(out[key])
                if stamp is None:
                    del out[key]
                else:
                    out[key] = stamp[:10]  # date only
    else:
        out = dict(row)
        if kind != "brief":
            out["figure_status"] = "value"
        for key in ("retrieved_at", "exported_at"):
            if key in out:
                stamp = _canonical_timestamp(out[key])
                if stamp is None:
                    del out[key]
                else:
                    out[key] = stamp
        out.pop("base_n", None)
    for key in LIST_FIELDS:
        if key not in out:
            continue
        ids = _json_list(out[key])
        if ids is not None and all(isinstance(i, str) for i in ids):
            ids = list(dict.fromkeys(ids))
        if ids is None or len(ids) < ID_PUBLISH_MIN:
            del out[key]
        elif isinstance(out[key], str):
            out[key] = json.dumps(ids, separators=(",", ":"))
        else:
            out[key] = ids
    out.pop("base_n", None)
    if kind != "observation":
        out["privacy_status"] = "pass"
    return out


# Strict formats. None means absent and is checked by the evidence and count rules.

_HTTPS_URL = re.compile(r"https://[^/?#@:%\s;]+(?:/[a-z-]+)*")
_HEX_ID = re.compile(r"[0-9a-f]{32,64}")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_SHA = re.compile(r"[0-9a-f]{64}")
_BINDING_KEY = re.compile(r"([A-Z]{2}):[a-z]+(?:_[a-z]+)*")
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_MONTH = re.compile(r"[0-9]{4}-(?:0[1-9]|1[0-2])")
_TIMESTAMP = re.compile(
    r"(20[23][0-9])-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z"
)
_TIMESTAMP_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
_TIMESTAMP_YEARS = (2020, 2035)


def _is_text(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _is_free_text(value: object) -> bool:
    return isinstance(value, str)


def _is_opaque_id(value: object) -> bool:
    return isinstance(value, str) and (
        _HEX_ID.fullmatch(value) is not None or _UUID.fullmatch(value) is not None
    )


def _is_sha(value: object) -> bool:
    return isinstance(value, str) and _SHA.fullmatch(value) is not None


def _is_country(value: object) -> bool:
    return isinstance(value, str) and value in configured_countries()


def _in_range(moment: dt.date) -> bool:
    return _YEAR_MIN <= moment.year <= _YEAR_MAX


def _is_date(value: object) -> bool:
    if not isinstance(value, str) or _DATE.fullmatch(value) is None:
        return False
    try:
        return _in_range(dt.date.fromisoformat(value))
    except ValueError:
        return False


def _is_month(value: object) -> bool:
    if not isinstance(value, str) or _MONTH.fullmatch(value) is None:
        return False
    return _YEAR_MIN <= int(value[:4]) <= _YEAR_MAX


def _canonical_timestamp(value: object) -> str | None:
    """The canonical form of a timestamp string, or None when it is not exactly that form."""
    if not isinstance(value, str) or _TIMESTAMP.fullmatch(value) is None:
        return None
    try:
        moment = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if not _TIMESTAMP_YEARS[0] <= moment.year <= _TIMESTAMP_YEARS[1]:
        return None
    return moment.strftime(_TIMESTAMP_FORMAT)


def _is_timestamp(value: object) -> bool:
    return _canonical_timestamp(value) is not None


def _is_finite_number(value: object) -> bool:
    """A plain int or float that is finite. A huge int that cannot be a float is not finite."""
    if not _is_plain_number(value):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _is_number(value: object) -> bool:
    return _is_finite_number(value)


def _is_count_value(value: object) -> TypeGuard[int]:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _json_list(value: object) -> list[object] | None:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return None
    return value if isinstance(value, list) else None


def _is_observation_ids(value: object) -> bool:
    ids = _json_list(value)
    return ids is not None and all(_is_opaque_id(i) for i in ids)


def _is_finding_ids(value: object) -> bool:
    # A non-list is refused by the brief's reference check, which names the rule.
    return not isinstance(value, list) or all(_is_opaque_id(i) for i in value)


def _is_binding_key(value: object) -> bool:
    if not isinstance(value, str):
        return False
    match = _BINDING_KEY.fullmatch(value)
    if match is None or match.group(1) not in configured_binding_prefixes():
        return False
    if _numeral_hit(value):
        return False
    if any(_glued_in_identifier(part) for part in value.split(":")):
        return False
    return not any(_spells_or_roman(token) for token in re.split(r"[:_.\-]", value))


_LONG_NUMBER_WORDS = tuple(sorted({w for w in _NUMBER_STEMS if len(w) >= 4} | {"none"}))
_SHORT_NUMBER_WORDS = ("one", "two", "six", "ten")
_CAMEL_SHORT_NUMBER = re.compile(r"(?i:one|two|six|ten)(?=[A-Z])")
_ORDINAL_SUFFIXES = ("st", "nd", "rd", "th")
_LIST_EXEMPT = frozenset({"freight", "freights", "weight", "weights", "height", "heights"})


def _split_ordinal(token: str) -> tuple[str, bool]:
    """A Roman core with a lowercase ordinal suffix (IIIrd, Vth), and whether one was found.

    Only a lowercase suffix counts, so uppercase words such as LIST and MIDST are not cut.
    """
    if len(token) > 2 and token[-2:] in _ORDINAL_SUFFIXES:
        return token[:-2], True
    return token, False


def _glued_word(text: str, word: str) -> bool:
    return text != word and (text.startswith(word) or text.endswith(word))


def _glued_in_prose(token: str) -> bool:
    """A prose token glued to a number word.

    A word of four or more letters at the start or end of a longer token blocks, which
    over-blocks words such as "threats" (accepted). A three-letter word blocks only when
    camel-cased against an uppercase letter ("TwoTeam"). "tenant", "someone", "phone" and
    "onerous" pass by design.
    """
    lowered = token.casefold()
    if lowered in _LIST_EXEMPT:
        return False
    if any(_glued_word(lowered, word) for word in _LONG_NUMBER_WORDS):
        return True
    return _CAMEL_SHORT_NUMBER.search(token) is not None


def _glued_in_identifier(part: str) -> bool:
    """An identifier part (a path segment or a key part) with a number word glued on.

    Letters only are joined across hyphens, underscores and dots, so "thr-ee" reads as
    "three". A three-letter word at either end blocks, so "onepeople" and "tenant" block
    in identifiers. That is stricter than prose on purpose: identifiers are controlled
    names, and the over-block is accepted.
    """
    squashed = re.sub(r"[^a-z]", "", part.casefold())
    words = _LONG_NUMBER_WORDS + _SHORT_NUMBER_WORDS
    return squashed in words or any(_glued_word(squashed, word) for word in words)


def _spells_or_roman(token: str) -> bool:
    return (
        _spells_number(token)
        or _is_roman_strict(token)
        or _is_number_run(token)
        or _repeated_tally(token)
    )


def _is_number_run(token: str) -> bool:
    """A token of six or more letters that is entirely number words, such as "onetwo".

    Shorter tokens are checked whole, so ordinary short words are not caught.
    """
    if len(token) < 6:
        return False
    reachable = [True] + [False] * len(token)
    for start in range(len(token)):
        if reachable[start]:
            for part in _NUMBER_STEMS:
                if token.startswith(part, start):
                    reachable[start + len(part)] = True
    return reachable[-1]


def _is_roman_strict(token: str) -> bool:
    """Any valid Roman numeral in any case, with or without an ordinal suffix.

    Without a suffix the core needs two or more letters. With one, a single letter counts.
    """
    core, ordinal = _split_ordinal(token)
    lowered = core.casefold()
    if len(lowered) < (1 if ordinal else 2):
        return False
    return set(lowered) <= _ROMAN_LOWER_LETTERS and _ROMAN.fullmatch(lowered.upper()) is not None


def _is_https_url(value: object, hosts: tuple[str, ...]) -> bool:
    """https, an allowlisted host, and a path of lowercase letter segments joined by "/".

    No query, fragment, port, userinfo, percent-encoding, digit of any script, underscore
    or path parameter is allowed. Digits and spelled numbers are the figure channels this
    rule closes.
    """
    if not isinstance(value, str) or _HTTPS_URL.fullmatch(value) is None:
        return False
    try:
        parts = urllib.parse.urlsplit(value)
    except ValueError:
        return False
    if parts.hostname not in hosts:
        return False
    segments = [segment for segment in parts.path.split("/") if segment]
    if any(len(segment.replace("-", "")) < 4 for segment in segments):
        return False
    if any(_glued_in_identifier(segment) for segment in segments):
        return False
    prefixes = configured_source_paths()
    if prefixes and not any(parts.path.startswith(prefix) for prefix in prefixes):
        return False
    if _numeral_hit(parts.path):
        return False
    return not any(_spells_or_roman(token) for token in _WORD.findall(parts.path.casefold()))


FIELD_RULES: dict[str, Callable[[object], bool]] = {
    "row_id": _is_opaque_id,
    "claim": _is_free_text,
    "summary": _is_free_text,
    "check_note": _is_free_text,
    "metric": _is_free_text,
    "source_group": _is_free_text,
    "country": _is_country,
    "collected_on": _is_date,
    "brief_date": _is_date,
    "period_start": _is_date,
    "period_end": _is_date,
    "as_of_month": _is_month,
    "binding_key": _is_binding_key,
    "content_sha256": _is_sha,
    "checksum_sha256": _is_sha,
    "retrieved_at": _is_timestamp,
    "exported_at": _is_timestamp,
    "raw_value": _is_number,
    "figure": _is_number,
    COUNT_FIELD: _is_count_value,
    "observation_ids": _is_observation_ids,
    "finding_ids": _is_finding_ids,
}


def _is_scalar(value: object) -> bool:
    return value is None or isinstance(value, str | int | float | bool | dt.datetime)


def _glued(name: str, token: str) -> bool:
    if name not in token:
        return False
    return len(name) >= _GLUED_LONG or len(token) - len(name) <= _GLUED_EXTRA


def _window_match(tokens: Sequence[str], names: frozenset[str], longest: int) -> bool:
    """True when consecutive tokens join to exactly one held name (spaced or punctuated)."""
    for start in range(len(tokens)):
        joined = ""
        for token in tokens[start:]:
            joined += token
            if len(joined) > longest:
                break
            if joined in names:
                return True
    return False


def _held_matcher(held_names: Sequence[str]) -> _HeldMatcher:
    folded = [_fold(name) for name in held_names if _is_text(name)]
    if not folded or len(folded) != len(held_names) or not all(folded):
        raise ResearchGuardError("No usable held names were loaded; refusing to review")
    unique = sorted(set(folded), key=len, reverse=True)
    word = "|".join(re.escape(name) + _NAME_SUFFIX for name in unique)
    squashed = frozenset(
        name.replace(" ", "") for name in unique if len(name.replace(" ", "")) >= _SPACED_MIN
    )
    glued = frozenset(name for name in squashed if len(name) >= _GLUED_MIN)
    longest = max((len(name) for name in squashed), default=0)
    return _HeldMatcher(re.compile(rf"(?<!\S)(?:{word})(?!\S)"), squashed, glued, longest)


def _skeleton(text: str) -> str:
    return "".join(CONFUSABLES.get(ch, ch) for ch in _clean(text))


def _skeleton_alt(text: str) -> str:
    """The skeleton with Greek nu read as n. Used only by the quantity check."""
    return "".join(_ALT_CONFUSABLES.get(ch, ch) for ch in _clean(text))


def _clean(text: str) -> str:
    """NFKC, with format and control characters removed."""
    return "".join(
        ch
        for ch in unicodedata.normalize("NFKC", text)
        if unicodedata.category(ch) not in ("Cf", "Cc")
    )


def _fold(text: str) -> str:
    """NFKD with combining marks, format, control and filler characters removed; casefolded.

    Every character that is not a letter or a digit becomes a space, so punctuation
    and spacing tricks cannot split a name.
    """
    kept = "".join(
        ch
        for ch in unicodedata.normalize("NFKD", text)
        if ch not in _FILLERS and unicodedata.category(ch) not in _FOLD_DROPPED
    )
    return " ".join(re.sub(r"[\W_]+", " ", kept.casefold()).split())


def _normalise(text: str) -> str:
    return " ".join(text.split())


def _is_filled(value: object) -> bool:
    if _is_text(value) or isinstance(value, dt.datetime):
        return True
    return isinstance(value, int) and not isinstance(value, bool)
