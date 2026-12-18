"""Betty Phase 3: knowledge-base ingestion workflow (synthetic only).

Pure Python, no persistence, no external calls, no client/private data, no
secrets, no payroll/compensation fields; person references are refused, not
stored. Refs #387.

Workflow: any uploaded document (csv/xlsx/pdf/docx/txt/json - text extraction
for pdf/docx happens in the service layer through the existing
``DocumentText`` reader, tabular parsing lives here) is

1. extracted to rows,
2. classified (AP27 / ATP / myScheduling / MMS / revenue / unknown) from its
   column signature, with the filename only as a tie-break hint,
3. column-mapped onto the talent-spine tables (aliases -> canonical fields),
4. validated and quarantined row by row (unmatched account/skill,
   duplicates, stale extracts, invalid RP/month, negative measures;
   payroll/compensation columns refuse the whole document), and
5. turned into draft artifacts - an executive brief, the three
   reconciliations and an exception report.

Spine identity follows the workshop join key: composite
``rp + skill + month + account`` plus a deterministic surrogate
``spine_line_id`` stored from day one. Agents draft; named owner roles sign
off outside this module. Nothing here commits headcount, budget or hires,
and no artifact is persisted as committed state.
"""

import csv
import hashlib
import io
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import Any

logger = logging.getLogger(__name__)

PILOT_RPS = frozenset({"SAP", "Oracle"})
STALE_DAYS_MONTHLY = 35
MAX_ROWS_PER_DOCUMENT = 500
MAX_DOCUMENTS = 10
_MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
_MONTH_COMPACT_RE = re.compile(r"^(\d{4})(0[1-9]|1[0-2])$")
_MONTH_SLASH_RE = re.compile(r"^(\d{4})/(0[1-9]|1[0-2])$")
_MONTH_NAME_RE = re.compile(r"^([A-Za-z]{3,9})[- ](\d{2}|\d{4})$")
_MONTH_NAMES = {
    name: index
    for index, name in enumerate(
        [
            "january",
            "february",
            "march",
            "april",
            "may",
            "june",
            "july",
            "august",
            "september",
            "october",
            "november",
            "december",
        ],
        start=1,
    )
}
_MONTH_NAMES.update({name[:3]: index for name, index in list(_MONTH_NAMES.items())})

# Payroll/compensation and person-name columns refuse the whole document.
# Token-based so "company" or "competency" never trip the "comp" token.
FORBIDDEN_TOKENS = frozenset(
    {
        "payroll",
        "compensation",
        "salary",
        "salaries",
        "bonus",
        "wage",
        "wages",
        "remuneration",
    }
)
FORBIDDEN_COLUMNS = frozenset(
    {"pay", "comp", "person_name", "employee_name", "staff_name", "full_name"}
)


class DocumentKind(Enum):
    AP27 = "ap27"
    ATP = "atp"
    MY_SCHEDULING = "myscheduling"
    MMS = "mms"
    REVENUE = "revenue"
    UNKNOWN = "unknown"


# Canonical spine fields and the header aliases that map onto them. Headers
# are normalised (lower-case, non-alphanumerics -> "_") before lookup.
COLUMN_ALIASES: dict[str, str] = {
    "account": "account_id",
    "account_code": "account_id",
    "account_id": "account_id",
    "client": "account_id",
    "client_id": "account_id",
    "account_name": "account_name",
    "client_name": "account_name",
    "rp": "rp",
    "practice": "rp",
    "resource_pool": "rp",
    "skill": "skill_id",
    "skill_code": "skill_id",
    "skill_id": "skill_id",
    "capability": "skill_id",
    "skill_name": "skill_name",
    "month": "month",
    "period": "month",
    "planning_month": "month",
    "expected_start_month": "month",
    "start_month": "month",
    "ap27_revenue": "ap27_revenue",
    "ambition_revenue": "ap27_revenue",
    "ambition_headcount": "ambition_headcount",
    "ambition_fte": "ambition_headcount",
    "demand_headcount": "ambition_headcount",
    "demand_fte": "demand_fte",
    "required_fte": "demand_fte",
    "atp_fte": "atp_fte",
    "atp_line_id": "atp_line_id",
    "official_submission_flag": "official_submission_flag",
    "official_flag": "official_submission_flag",
    "submission_date": "submission_date",
    "role_id": "role_id",
    "open_role_id": "role_id",
    "level": "level",
    "location": "location",
    "channel": "channel",
    "open_date": "open_date",
    "ageing_days": "ageing_days",
    "aging_days": "ageing_days",
    "status": "status",
    "opportunity_id": "opportunity_id",
    "stage": "stage",
    "expected_revenue": "expected_revenue",
    "probability": "probability",
    "revenue": "revenue",
    "revenue_growth_rate": "revenue_growth_rate",
    "revenue_growth": "revenue_growth_rate",
    "headcount_baseline": "headcount_baseline",
    "baseline_headcount": "headcount_baseline",
    "cg_lead": "owner_role",
    "owner": "owner_role",
    "owner_role": "owner_role",
    "strategic_initiative_flag": "strategic_initiative_flag",
    "extract_date": "extract_date",
    "as_of_date": "extract_date",
}

# Column signature per kind: (required-ish fields, distinctive fields).
# Classification scores distinctive hits double; a kind needs at least one
# distinctive field and the best score, else the document is unknown.
_SIGNATURES: dict[DocumentKind, tuple[frozenset[str], frozenset[str]]] = {
    DocumentKind.AP27: (
        frozenset({"account_id", "rp", "month"}),
        frozenset({"ap27_revenue", "ambition_headcount", "strategic_initiative_flag"}),
    ),
    DocumentKind.ATP: (
        frozenset({"rp", "skill_id", "month"}),
        frozenset({"atp_fte", "atp_line_id", "official_submission_flag"}),
    ),
    DocumentKind.MY_SCHEDULING: (
        frozenset({"account_id", "rp", "skill_id"}),
        frozenset({"role_id", "ageing_days", "open_date"}),
    ),
    DocumentKind.MMS: (
        frozenset({"account_id", "rp"}),
        frozenset({"opportunity_id", "expected_revenue", "probability", "stage"}),
    ),
    DocumentKind.REVENUE: (
        frozenset({"rp", "month"}),
        frozenset({"revenue", "revenue_growth_rate", "headcount_baseline"}),
    ),
}

# Primary key per kind, for duplicate quarantine.
PRIMARY_KEYS: dict[DocumentKind, tuple[str, ...]] = {
    DocumentKind.AP27: ("account_id", "rp", "month"),
    DocumentKind.ATP: ("atp_line_id",),
    DocumentKind.MY_SCHEDULING: ("role_id",),
    DocumentKind.MMS: ("opportunity_id",),
    DocumentKind.REVENUE: ("rp", "month"),
}

# Join fields a row must carry to land on the spine, per kind. AP27 is
# account x RP x month grain (skill optional); ATP is RP x skill x month;
# myScheduling roles join on account + RP + skill (month optional).
_REQUIRED_JOIN_FIELDS: dict[DocumentKind, tuple[str, ...]] = {
    DocumentKind.AP27: ("account_id", "rp", "month"),
    DocumentKind.ATP: ("rp", "skill_id", "month"),
    DocumentKind.MY_SCHEDULING: ("account_id", "rp", "skill_id"),
    DocumentKind.MMS: ("account_id", "rp"),
    DocumentKind.REVENUE: ("rp", "month"),
}

_NON_NEGATIVE: dict[DocumentKind, tuple[str, ...]] = {
    DocumentKind.AP27: ("ap27_revenue", "ambition_headcount", "demand_fte"),
    DocumentKind.ATP: ("atp_fte",),
    DocumentKind.MY_SCHEDULING: ("ageing_days",),
    DocumentKind.MMS: ("expected_revenue",),
    DocumentKind.REVENUE: ("revenue", "headcount_baseline"),
}

OWNER_ROLES: dict[str, str] = {
    "executive_brief": "planning_lead_role",
    "reconciliation_report": "planning_lead_role",
    "exception_report": "planning_lead_role",
    "revenue_to_atp": "finance_role",
    "ambition_to_rp": "cg_lead_role",
    "capability_to_rp": "rp_lead_role",
}


@dataclass
class ExtractedDocument:
    """One uploaded file after extraction, before classification."""

    filename: str
    format: str  # csv | xlsx | pdf | docx | txt | json
    rows: list[dict[str, str]] = field(default_factory=list)
    text_chars: int = 0
    extraction_error: str = ""


def normalise_header(header: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(header).strip().lower()).strip("_")


def forbidden_columns(headers: list[str]) -> list[str]:
    """Payroll/comp/person-name columns present, field names only."""
    bad = []
    for header in headers:
        normalised = normalise_header(header)
        tokens = set(normalised.split("_"))
        if normalised in FORBIDDEN_COLUMNS or tokens & FORBIDDEN_TOKENS:
            bad.append(normalised)
    return sorted(set(bad))


def map_columns(rows: list[dict[str, str]]) -> tuple[list[dict[str, str]], dict[str, str]]:
    """Rename known aliases to canonical spine fields; keep the rest as-is
    (normalised) so classification and exceptions can still name them."""
    mapping: dict[str, str] = {}
    mapped: list[dict[str, str]] = []
    for row in rows:
        out: dict[str, str] = {}
        for header, value in row.items():
            normalised = normalise_header(header)
            canonical = COLUMN_ALIASES.get(normalised, normalised)
            mapping[normalised] = canonical
            # First column wins on a canonical collision; the duplicate is
            # reported through the mapping, never silently merged.
            out.setdefault(canonical, "" if value is None else str(value).strip())
        mapped.append(out)
    return mapped, mapping


def classify(rows: list[dict[str, str]], filename: str = "") -> tuple[DocumentKind, dict[str, int]]:
    """Classify from the canonical column signature; filename breaks ties."""
    headers = set(rows[0]) if rows else set()
    scores: dict[str, int] = {}
    for kind, (required, distinctive) in _SIGNATURES.items():
        distinctive_hits = len(headers & distinctive)
        if not distinctive_hits:
            scores[kind.value] = 0
            continue
        scores[kind.value] = distinctive_hits * 2 + len(headers & required)
        if kind.value in normalise_header(filename):
            scores[kind.value] += 1
    best = max(scores.values(), default=0)
    winners = [kind for kind, score in scores.items() if score == best and score > 0]
    if len(winners) != 1:
        return DocumentKind.UNKNOWN, scores
    return DocumentKind(winners[0]), scores


def normalise_rp(value: str) -> str | None:
    text = normalise_header(value or "")
    if text in {"sap", "rp_sap"}:
        return "SAP"
    if text in {"oracle", "rp_oracle"}:
        return "Oracle"
    return None


def normalise_month(value: str) -> str | None:
    text = str(value or "").strip()
    for pattern in (_MONTH_RE, _MONTH_SLASH_RE, _MONTH_COMPACT_RE):
        match = pattern.match(text)
        if match:
            return f"{match.group(1)}-{match.group(2)}"
    match = _MONTH_NAME_RE.match(text)
    if match:
        month = _MONTH_NAMES.get(match.group(1).lower())
        if month:
            year = match.group(2)
            year = f"20{year}" if len(year) == 2 else year
            return f"{year}-{month:02d}"
    return None


def spine_line_id(rp: str, skill_id: str, month: str, account_id: str) -> str:
    """Surrogate spine ID (join-key option B), deterministic on the
    composite natural key ``rp + skill + month + account`` (option A)."""
    key = "|".join([rp, skill_id, month, account_id])
    return "spine_" + hashlib.sha256(key.encode()).hexdigest()[:16]


def _num(row: dict[str, str], field_name: str) -> float | None:
    try:
        return float(str(row.get(field_name, "")).replace(",", ""))
    except TypeError, ValueError:
        return None


def _parse_date(value: str) -> date | None:
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError:
        return None


def _truthy(value: str) -> bool:
    return str(value or "").strip().lower() in {"true", "yes", "y", "1"}


# ---------------------------------------------------------------------------
# Extraction: tabular formats here; pdf/docx text arrives from the service
# layer's existing DocumentText reader and is parsed as tabular text.
# ---------------------------------------------------------------------------


def rows_from_csv_text(text: str) -> list[dict[str, str]]:
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    if not reader.fieldnames:
        return []
    return [
        {str(k): ("" if v is None else str(v)) for k, v in row.items() if k}
        for row in reader
        if any(str(v or "").strip() for v in row.values())
    ][:MAX_ROWS_PER_DOCUMENT]


def rows_from_json_text(text: str) -> list[dict[str, str]]:
    payload: Any = json.loads(text)
    if isinstance(payload, dict):
        for key in ("rows", "data", "records", "items"):
            if isinstance(payload.get(key), list):
                payload = payload[key]
                break
        else:
            payload = [payload]
    if not isinstance(payload, list):
        raise TypeError("json document is not a row list")
    rows = []
    for item in payload[:MAX_ROWS_PER_DOCUMENT]:
        if isinstance(item, dict):
            rows.append({str(k): ("" if v is None else str(v)) for k, v in item.items()})
    return rows


def rows_from_tabular_text(text: str) -> list[dict[str, str]]:
    """Rows from extracted pdf/docx/txt text: the first line that splits
    into >=3 cells on tab/pipe/comma is the header; later lines with the
    same cell count are rows. Prose yields no rows (unknown document)."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for index, line in enumerate(lines):
        for delimiter in ("\t", "|", ","):
            cells = [cell.strip() for cell in line.split(delimiter)]
            if len(cells) < 3 or not any(normalise_header(c) in COLUMN_ALIASES for c in cells):
                continue
            rows = []
            for following in lines[index + 1 :]:
                values = [cell.strip() for cell in following.split(delimiter)]
                if len(values) == len(cells):
                    rows.append(dict(zip(cells, values, strict=True)))
                if len(rows) >= MAX_ROWS_PER_DOCUMENT:
                    break
            if rows:
                return rows
    return []


def rows_from_xlsx_bytes(data: bytes) -> list[dict[str, str]]:
    """First sheet with a recognisable header row, via the repo's existing
    openpyxl dependency (lazy import, read-only streaming)."""
    from openpyxl import load_workbook  # lazy: optional at boot

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        for sheet in workbook.worksheets:
            iterator = sheet.iter_rows(values_only=True)
            for header_row in iterator:
                headers = ["" if cell is None else str(cell).strip() for cell in header_row]
                if sum(normalise_header(h) in COLUMN_ALIASES for h in headers) < 2:
                    continue
                rows = []
                for values in iterator:
                    row = {
                        headers[i]: ("" if value is None else str(value).strip())
                        for i, value in enumerate(values)
                        if i < len(headers) and headers[i]
                    }
                    if any(row.values()):
                        rows.append(row)
                    if len(rows) >= MAX_ROWS_PER_DOCUMENT:
                        break
                if rows:
                    return rows
                break
    finally:
        workbook.close()
    return []


def extract_document(
    filename: str, data: bytes, extracted_text: str | None = None
) -> ExtractedDocument:
    """Extract rows from one uploaded file. ``extracted_text`` carries the
    service layer's DocumentText output for pdf/docx; every other format is
    parsed here. Failures are reported on the document, never raised, so
    one bad file cannot sink the batch."""
    suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    document = ExtractedDocument(filename=filename, format=suffix or "unknown")
    try:
        if suffix == "csv":
            text = data.decode("utf-8-sig")
            document.text_chars = len(text)
            document.rows = rows_from_csv_text(text)
        elif suffix == "json":
            text = data.decode("utf-8-sig")
            document.text_chars = len(text)
            document.rows = rows_from_json_text(text)
        elif suffix == "xlsx":
            document.rows = rows_from_xlsx_bytes(data)
        elif suffix in {"pdf", "docx", "txt"}:
            text = extracted_text if extracted_text is not None else data.decode("utf-8-sig")
            document.text_chars = len(text)
            # A .txt may be CSV-shaped; tabular text covers both.
            document.rows = rows_from_tabular_text(text) or (
                rows_from_csv_text(text) if suffix == "txt" else []
            )
        else:
            document.extraction_error = f"unsupported format .{suffix or '?'}"
    except Exception as exc:  # reported, never echoed with content
        document.extraction_error = f"extraction failed: {type(exc).__name__}"
        logger.warning("kb ingestion extraction failed for %s: %s", suffix, type(exc).__name__)
    return document


# ---------------------------------------------------------------------------
# Validation, spine mapping, quarantine
# ---------------------------------------------------------------------------


@dataclass
class _Accepted:
    kind: DocumentKind
    row: dict[str, str]
    join_key: dict[str, str]
    spine_line_id: str
    row_hash: str


def _row_hash(row: dict[str, str]) -> str:
    canonical = json.dumps(row, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def _quarantine_reason(
    kind: DocumentKind,
    row: dict[str, str],
    *,
    known_accounts: set[str],
    known_skills: set[str],
    reference_date: date | None,
) -> str | None:
    for field_name in _REQUIRED_JOIN_FIELDS[kind]:
        if not row.get(field_name):
            return f"missing join field {field_name}"
    if normalise_rp(row.get("rp", "")) is None:
        return "invalid rp outside pilot"
    if row.get("month") and normalise_month(row["month"]) is None:
        return "invalid month"
    extract = _parse_date(row.get("extract_date", ""))
    if row.get("extract_date") and extract is None:
        return "invalid extract_date"
    if (
        extract is not None
        and reference_date is not None
        and (reference_date - extract).days > STALE_DAYS_MONTHLY
    ):
        return f"stale extract_date {extract} >{STALE_DAYS_MONTHLY}d before {reference_date}"
    if known_accounts and row.get("account_id") and row["account_id"] not in known_accounts:
        return f"unmatched account_id {row['account_id']}"
    if known_skills and row.get("skill_id") and row["skill_id"] not in known_skills:
        return f"unmatched skill_id {row['skill_id']}"
    for field_name in _NON_NEGATIVE[kind]:
        if row.get(field_name):
            value = _num(row, field_name)
            if value is None:
                return f"invalid numeric {field_name}"
            if value < 0:
                return f"negative {field_name}"
    if kind is DocumentKind.MMS and row.get("probability"):
        probability = _num(row, "probability")
        if probability is None or not 0 <= probability <= 1:
            return "invalid probability outside 0-1"
    if (
        kind is DocumentKind.MY_SCHEDULING
        and row.get("status")
        and row["status"].strip().lower() not in {"open", "filled", "cancelled"}
    ):
        return "invalid role status"
    return None


def _join_key(row: dict[str, str]) -> dict[str, str]:
    return {
        "rp": normalise_rp(row.get("rp", "")) or row.get("rp", ""),
        "skill_id": row.get("skill_id", ""),
        "month": normalise_month(row.get("month", "")) or row.get("month", ""),
        "account_id": row.get("account_id", ""),
    }


# ---------------------------------------------------------------------------
# Reconciliations and draft artifacts
# ---------------------------------------------------------------------------


def _variance_pct(left: float, right: float) -> float:
    if left == 0 and right == 0:
        return 0.0
    base = max(abs(left), abs(right), 1e-9)
    return round(abs(left - right) / base * 100, 2)


def _reconciliation(
    rec_id: str,
    scope: str,
    left_label: str,
    left: float,
    right_label: str,
    right: float,
    exceptions: list[str],
    *,
    placeholder: bool = False,
) -> dict[str, Any]:
    matched = round(min(left, right), 2)
    return {
        "id": rec_id,
        "scope": scope,
        "left_label": left_label,
        "left_total": round(left, 2),
        "right_label": right_label,
        "right_total": round(right, 2),
        "matched_total": matched,
        "unmatched_total": round(abs(left - right), 2),
        "variance_pct": _variance_pct(left, right),
        "placeholder": placeholder,
        "exceptions": exceptions,
        "owner_role": OWNER_ROLES[rec_id],
        "state": "draft",
        "sign_off_required": True,
        "commits_nothing": True,
    }


def _three_reconciliations(
    accepted: list[_Accepted], present_kinds: set[DocumentKind]
) -> list[dict[str, Any]]:
    by_kind: dict[DocumentKind, list[_Accepted]] = {}
    for item in accepted:
        by_kind.setdefault(item.kind, []).append(item)

    def total(kind: DocumentKind, field_name: str, *, official_only: bool = False) -> float:
        rows = by_kind.get(kind, [])
        if official_only:
            rows = [r for r in rows if _truthy(r.row.get("official_submission_flag", "true"))]
        return round(sum(_num(r.row, field_name) or 0.0 for r in rows), 2)

    ambition = total(DocumentKind.AP27, "ambition_headcount")
    skill_demand = round(
        total(DocumentKind.AP27, "demand_fte")
        + sum(
            1.0
            for r in by_kind.get(DocumentKind.MY_SCHEDULING, [])
            if r.row.get("status", "open").strip().lower() == "open"
        ),
        2,
    )
    atp_official = total(DocumentKind.ATP, "atp_fte", official_only=True)
    atp_all = total(DocumentKind.ATP, "atp_fte")

    # 1. Revenue -> official ATP. Affordable FTE caps headcount growth at
    # roughly a third of revenue growth; without a revenue document the
    # ratio is a flagged placeholder, never a silent real figure.
    revenue_rows = by_kind.get(DocumentKind.REVENUE, [])
    placeholder = DocumentKind.REVENUE not in present_kinds or not revenue_rows
    if placeholder:
        affordable = ambition
        revenue_exceptions = [
            "revenue extract missing: affordability is a placeholder ratio, flagged in every brief"
        ]
    else:
        affordable = round(
            sum(
                (_num(r.row, "headcount_baseline") or 0.0)
                * (1 + (_num(r.row, "revenue_growth_rate") or 0.0) / 3)
                for r in revenue_rows
            ),
            2,
        )
        revenue_exceptions = []
    if atp_all != atp_official:
        revenue_exceptions.append(
            f"unofficial ATP lines excluded: {round(atp_all - atp_official, 2)} FTE"
        )

    # 3. Capability/skill demand -> RP line, per rp+skill+month key.
    demand_by_key: dict[tuple[str, str, str], float] = {}
    for item in by_kind.get(DocumentKind.AP27, []):
        if item.join_key["skill_id"]:
            key = (item.join_key["rp"], item.join_key["skill_id"], item.join_key["month"])
            demand_by_key[key] = demand_by_key.get(key, 0.0) + (_num(item.row, "demand_fte") or 0.0)
    for item in by_kind.get(DocumentKind.MY_SCHEDULING, []):
        if item.row.get("status", "open").strip().lower() == "open":
            key = (item.join_key["rp"], item.join_key["skill_id"], item.join_key["month"])
            demand_by_key[key] = demand_by_key.get(key, 0.0) + 1.0
    atp_by_key: dict[tuple[str, str, str], float] = {}
    for item in by_kind.get(DocumentKind.ATP, []):
        if _truthy(item.row.get("official_submission_flag", "true")):
            key = (item.join_key["rp"], item.join_key["skill_id"], item.join_key["month"])
            atp_by_key[key] = atp_by_key.get(key, 0.0) + (_num(item.row, "atp_fte") or 0.0)
    skill_exceptions = [
        f"unmatched skill demand {rp}/{skill}/{month or 'no-month'}: {round(value, 2)} FTE"
        for (rp, skill, month), value in sorted(demand_by_key.items())
        if (rp, skill, month) not in atp_by_key
    ]

    ambition_exceptions = []
    if DocumentKind.AP27 not in present_kinds:
        ambition_exceptions.append("no AP27 document in batch: ambition side is empty")
    if DocumentKind.ATP not in present_kinds:
        ambition_exceptions.append("no ATP document in batch: RP line side is empty")

    return [
        _reconciliation(
            "revenue_to_atp",
            "batch",
            "affordable_fte",
            affordable,
            "official_atp_fte",
            atp_official,
            revenue_exceptions,
            placeholder=placeholder,
        ),
        _reconciliation(
            "ambition_to_rp",
            "batch",
            "ambition_headcount",
            ambition,
            "official_atp_fte",
            atp_official,
            ambition_exceptions,
        ),
        _reconciliation(
            "capability_to_rp",
            "batch",
            "skill_demand_fte",
            skill_demand,
            "official_atp_fte",
            atp_official,
            skill_exceptions,
        ),
    ]


def _artifact(
    kind: str, title: str, body_lines: list[str], provenance: dict[str, Any]
) -> dict[str, Any]:
    body = "\n".join(body_lines)
    return {
        "artifact_id": "artifact_" + hashlib.sha256(f"{kind}|{body}".encode()).hexdigest()[:16],
        "kind": kind,
        "title": title,
        "state": "draft",
        "owner_role": OWNER_ROLES[kind],
        "sign_off_required": True,
        "persisted": False,
        "commits_nothing": True,
        "body_markdown": body,
        "provenance": provenance,
    }


# ---------------------------------------------------------------------------
# The workflow
# ---------------------------------------------------------------------------


def ingest_batch(
    documents: list[ExtractedDocument],
    *,
    known_accounts: set[str] | None = None,
    known_skills: set[str] | None = None,
    reference_date: date | None = None,
) -> dict[str, Any]:
    """Run the ingestion workflow over one batch of uploaded documents.

    Cross-document sense-making: accounts named by AP27/MMS documents and
    skills named by ATP documents in the same batch become the known sets
    for unmatched checks, unless the caller supplies explicit sets (the
    tables' current spine). Returns counts, quarantine, spine mapping,
    the three reconciliations and draft artifacts - never raw rows.
    """
    if len(documents) > MAX_DOCUMENTS:
        raise ValueError(f"at most {MAX_DOCUMENTS} documents per batch")

    prepared: list[dict[str, Any]] = []
    for document in documents:
        mapped, mapping = map_columns(document.rows)
        kind, scores = classify(mapped, document.filename)
        prepared.append(
            {
                "document": document,
                "rows": mapped,
                "mapping": mapping,
                "kind": kind,
                "scores": scores,
                "forbidden": forbidden_columns(list(document.rows[0]) if document.rows else []),
            }
        )

    batch_accounts = {
        row["account_id"]
        for item in prepared
        if item["kind"] in {DocumentKind.AP27, DocumentKind.MMS}
        for row in item["rows"]
        if row.get("account_id")
    }
    batch_skills = {
        row["skill_id"]
        for item in prepared
        if item["kind"] is DocumentKind.ATP
        for row in item["rows"]
        if row.get("skill_id")
    }
    accounts = known_accounts if known_accounts is not None else batch_accounts
    skills = known_skills if known_skills is not None else batch_skills

    accepted: list[_Accepted] = []
    document_reports: list[dict[str, Any]] = []
    exceptions: list[dict[str, Any]] = []
    seen_primary: set[tuple[str, tuple[str, ...]]] = set()
    present_kinds: set[DocumentKind] = set()

    for item in prepared:
        document: ExtractedDocument = item["document"]
        kind: DocumentKind = item["kind"]
        rows: list[dict[str, str]] = item["rows"]
        report: dict[str, Any] = {
            "filename": document.filename,
            "format": document.format,
            "classified_as": kind.value,
            "classification_scores": item["scores"],
            "column_mapping": item["mapping"],
            "rows_received": len(rows),
            "rows_accepted": 0,
            "rows_quarantined": 0,
            "refused": False,
            "refusal_reason": "",
            "extraction_error": document.extraction_error,
            "text_chars": document.text_chars,
        }
        document_reports.append(report)

        if document.extraction_error:
            report["refused"] = True
            report["refusal_reason"] = document.extraction_error
            exceptions.append(
                {
                    "filename": document.filename,
                    "reason": document.extraction_error,
                    "owner_role": OWNER_ROLES["exception_report"],
                }
            )
            continue
        if item["forbidden"]:
            # Field names only, never the values that arrived under them.
            report["refused"] = True
            report["refusal_reason"] = "payroll/compensation columns refused: " + ", ".join(
                item["forbidden"]
            )
            exceptions.append(
                {
                    "filename": document.filename,
                    "reason": report["refusal_reason"],
                    "owner_role": OWNER_ROLES["exception_report"],
                }
            )
            continue
        if kind is DocumentKind.UNKNOWN:
            report["rows_quarantined"] = len(rows)
            reason = (
                "unknown document type: no AP27/ATP/myScheduling/MMS/revenue "
                "column signature matched"
                if rows
                else "unknown document type: no tabular rows extracted"
            )
            exceptions.append(
                {
                    "filename": document.filename,
                    "reason": reason,
                    "owner_role": OWNER_ROLES["exception_report"],
                }
            )
            continue

        present_kinds.add(kind)
        for row in rows:
            primary = tuple(row.get(c, "") for c in PRIMARY_KEYS[kind])
            reason = None
            if all(primary) and (kind.value, primary) in seen_primary:
                reason = f"duplicate primary key {'/'.join(primary)}"
            elif all(primary):
                seen_primary.add((kind.value, primary))
            if reason is None:
                reason = _quarantine_reason(
                    kind,
                    row,
                    known_accounts=accounts,
                    known_skills=skills,
                    reference_date=reference_date,
                )
            if reason:
                report["rows_quarantined"] += 1
                exceptions.append(
                    {
                        "filename": document.filename,
                        "kind": kind.value,
                        "row_ref": "/".join(primary) if all(primary) else "unkeyed",
                        "reason": reason,
                        "owner_role": OWNER_ROLES["exception_report"],
                    }
                )
            else:
                join = _join_key(row)
                accepted.append(
                    _Accepted(
                        kind=kind,
                        row=row,
                        join_key=join,
                        spine_line_id=spine_line_id(
                            join["rp"], join["skill_id"], join["month"], join["account_id"]
                        ),
                        row_hash=_row_hash(row),
                    )
                )
                report["rows_accepted"] += 1

    reconciliations = _three_reconciliations(accepted, present_kinds)
    placeholder = any(rec["placeholder"] for rec in reconciliations)
    totals = {
        "documents": len(documents),
        "rows_received": sum(r["rows_received"] for r in document_reports),
        "rows_accepted": len(accepted),
        "rows_quarantined": sum(r["rows_quarantined"] for r in document_reports),
        "documents_refused": sum(1 for r in document_reports if r["refused"]),
        "exceptions": len(exceptions),
    }
    provenance = {
        "source_files": [d.filename for d in documents],
        "document_kinds": sorted(kind.value for kind in present_kinds),
        "reference_date": reference_date.isoformat() if reference_date else None,
        "affordability_placeholder": placeholder,
        "join_key": "rp+skill+month+account with surrogate spine_line_id",
    }

    brief_lines = [
        "# Executive brief (draft)",
        "",
        f"Ingested {totals['documents']} document(s): "
        f"{totals['rows_accepted']} spine rows accepted, "
        f"{totals['rows_quarantined']} quarantined, "
        f"{totals['documents_refused']} refused.",
        "Kinds recognised: " + (", ".join(provenance["document_kinds"]) or "none") + ".",
    ]
    if placeholder:
        brief_lines.append(
            "Affordability ratios are PLACEHOLDER: no revenue extract in this batch."
        )
    for rec in reconciliations:
        brief_lines.append(
            f"- {rec['id']}: {rec['left_label']} {rec['left_total']} vs "
            f"{rec['right_label']} {rec['right_total']} "
            f"(variance {rec['variance_pct']}%, owner {rec['owner_role']})."
        )
    brief_lines.append(
        "Agents drafted this brief; named owner roles sign off before any "
        "commitment. Nothing here is persisted or committed."
    )

    reconciliation_lines = ["# Three reconciliations (draft)", ""]
    for rec in reconciliations:
        reconciliation_lines.append(f"## {rec['id']} ({rec['scope']}) - owner {rec['owner_role']}")
        reconciliation_lines.append(
            f"Matched {rec['matched_total']}, unmatched {rec['unmatched_total']}, "
            f"variance {rec['variance_pct']}%"
            + (" [placeholder affordability]" if rec["placeholder"] else "")
            + "."
        )
        reconciliation_lines.extend(f"- Exception: {e}" for e in rec["exceptions"])

    exception_lines = ["# Exception report (draft)", ""]
    if exceptions:
        exception_lines.extend(
            f"- {e['filename']}: {e['reason']} (owner {e['owner_role']})" for e in exceptions
        )
    else:
        exception_lines.append("No exceptions: every row joined the spine cleanly.")

    artifacts = [
        _artifact("executive_brief", "Executive brief", brief_lines, provenance),
        _artifact(
            "reconciliation_report", "Three reconciliations", reconciliation_lines, provenance
        ),
        _artifact("exception_report", "Exception report", exception_lines, provenance),
    ]

    return {
        "totals": totals,
        "documents": document_reports,
        "spine_records": [
            {
                "kind": item.kind.value,
                "join_key": item.join_key,
                "spine_line_id": item.spine_line_id,
                "row_hash": item.row_hash,
            }
            for item in accepted
        ],
        "exceptions": exceptions,
        "reconciliations": reconciliations,
        "artifacts": artifacts,
        "affordability_placeholder": placeholder,
        "provenance": provenance,
        "state": "draft",
        "persisted": False,
        "commits_nothing": True,
        "sign_off_required": True,
    }


def synthetic_documents() -> list[ExtractedDocument]:
    """Synthetic batch with planted mismatches: an unmatched account, a
    duplicate ATP line, a stale AP27 row, an unknown prose document and a
    payroll-column document that must be refused. No revenue document, so
    affordability stays a flagged placeholder."""
    ap27 = (
        "account_id,account_name,rp,skill_id,month,ap27_revenue,"
        "ambition_headcount,demand_fte,extract_date\n"
        "ACCT-SYN-1,Synthetic One,SAP,SK-SYN-1,2027-02,1000000,10,10,2027-01-08\n"
        "ACCT-SYN-2,Synthetic Two,Oracle,SK-SYN-2,2027-02,500000,4,4,2026-11-01\n"
    )
    atp = (
        "atp_line_id,rp,skill_id,skill_name,month,atp_fte,"
        "official_submission_flag,extract_date\n"
        "ATP-1,SAP,SK-SYN-1,Synthetic skill,2027-02,9,true,2027-01-08\n"
        "ATP-1,SAP,SK-SYN-1,Synthetic skill,2027-02,9,true,2027-01-08\n"
        "ATP-2,Oracle,SK-SYN-2,Synthetic skill,2027-02,4,true,2027-01-08\n"
    )
    scheduling = (
        "role_id,account_id,rp,skill_id,level,location,channel,open_date,"
        "ageing_days,status,extract_date\n"
        "ROLE-1,ACCT-SYN-1,SAP,SK-SYN-1,L3,SG,buy,2026-12-09,30,open,2027-01-08\n"
        "ROLE-2,ACCT-UNKNOWN,SAP,SK-SYN-1,L3,SG,buy,2026-12-09,30,open,2027-01-08\n"
    )
    prose = "Workshop notes\nNothing tabular here, just synthetic prose.\n"
    payroll = "account_id,rp,month,salary_band\nACCT-SYN-1,SAP,2027-02,redacted\n"
    return [
        extract_document("betty_ap27_20270108.csv", ap27.encode()),
        extract_document("betty_atp_20270108.csv", atp.encode()),
        extract_document("betty_myscheduling_20270108.csv", scheduling.encode()),
        extract_document("workshop-notes.txt", prose.encode()),
        extract_document("payroll-shaped.csv", payroll.encode()),
    ]


def synthetic_example() -> dict[str, Any]:
    return ingest_batch(synthetic_documents(), reference_date=date(2027, 1, 10))


def _self_check() -> None:
    result = synthetic_example()
    assert result["totals"]["documents"] == 5
    assert result["affordability_placeholder"] is True
    assert len(result["reconciliations"]) == 3
    assert len(result["artifacts"]) == 3
    assert all(a["state"] == "draft" and a["commits_nothing"] for a in result["artifacts"])
    reasons = " ".join(e["reason"] for e in result["exceptions"])
    assert "duplicate primary key" in reasons
    assert "unmatched account_id" in reasons
    assert "stale extract_date" in reasons
    assert "payroll/compensation columns refused" in reasons
    assert "unknown document type" in reasons


if __name__ == "__main__":
    _self_check()
    logger.info("phase3_kb_ingestion self-check ok")
