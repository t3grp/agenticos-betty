"""Betty Phase 3: talent spine data loading (implemented, synthetic only).

Pure Python, no I/O, no external calls, no client/private data, no secrets,
no payroll/compensation fields; person references pseudonymised (none here).

Rules (spec sections 4-5):
  Reject whole file: missing required columns, duplicate primary keys,
    invalid month or RP.
  Quarantine row (file still loads): unmatched account/skill, negative
    FTE/revenue/headcount, stale extract_date (>35 days, monthly cycle),
    invalid probability/status/ageing/boolean/numeric values.
Every accepted record carries provenance: source system/file, extract date,
load timestamp, owner, and a deterministic row hash.
Missing revenue extract => placeholder affordability ratios must be flagged
in every downstream brief (see ``placeholder_ratios_required``).
"""

import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import date
from enum import Enum

logger = logging.getLogger(__name__)

PILOT_RPS = frozenset({"SAP", "Oracle"})
STALE_DAYS_MONTHLY = 35
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_FILENAME_RE = re.compile(r"^betty_(ap27|atp|myscheduling|mms|revenue)_(\d{8})\.csv$")
ROLE_STATUSES = frozenset({"open", "filled", "cancelled"})


class ExtractKind(Enum):
    AP27 = "ap27"
    ATP = "atp"
    MY_SCHEDULING = "myscheduling"
    MMS = "mms"
    REVENUE = "revenue"


REQUIRED_COLUMNS: dict[ExtractKind, tuple[str, ...]] = {
    ExtractKind.AP27: (
        "account_id",
        "account_name",
        "rp",
        "cg_lead",
        "month",
        "ap27_revenue",
        "ambition_headcount",
        "strategic_initiative_flag",
        "extract_date",
    ),
    ExtractKind.ATP: (
        "atp_line_id",
        "rp",
        "skill_id",
        "skill_name",
        "month",
        "atp_fte",
        "official_submission_flag",
        "submission_date",
        "extract_date",
    ),
    ExtractKind.MY_SCHEDULING: (
        "role_id",
        "account_id",
        "rp",
        "skill_id",
        "level",
        "location",
        "channel",
        "open_date",
        "ageing_days",
        "status",
        "extract_date",
    ),
    ExtractKind.MMS: (
        "opportunity_id",
        "account_id",
        "rp",
        "stage",
        "expected_revenue",
        "expected_start_month",
        "probability",
        "extract_date",
    ),
    ExtractKind.REVENUE: (
        "rp",
        "month",
        "revenue",
        "revenue_growth_rate",
        "headcount_baseline",
        "extract_date",
    ),
}

# Primary key per extract; duplicates reject the whole file.
PRIMARY_KEYS: dict[ExtractKind, tuple[str, ...]] = {
    ExtractKind.AP27: ("account_id", "rp", "month"),
    ExtractKind.ATP: ("atp_line_id",),
    ExtractKind.MY_SCHEDULING: ("role_id",),
    ExtractKind.MMS: ("opportunity_id",),
    ExtractKind.REVENUE: ("rp", "month"),
}
_MONTH_FIELDS = {
    ExtractKind.AP27: "month",
    ExtractKind.ATP: "month",
    ExtractKind.MMS: "expected_start_month",
    ExtractKind.REVENUE: "month",
}
# Numeric total used for variance vs prior cycle, per extract.
_TOTAL_FIELD = {
    ExtractKind.AP27: "ambition_headcount",
    ExtractKind.ATP: "atp_fte",
    ExtractKind.MMS: "expected_revenue",
    ExtractKind.REVENUE: "revenue",
}


@dataclass(frozen=True)
class Provenance:
    source_system: str
    source_file: str
    extract_date: str
    load_timestamp: str
    row_hash: str
    owner: str


@dataclass(frozen=True)
class LoadedRecord:
    row: dict[str, str]
    provenance: Provenance


@dataclass
class LoadReport:
    kind: ExtractKind
    rows_received: int
    rows_accepted: int
    rows_quarantined: int
    unmatched_join_pct: float
    variance_vs_prior_pct: float | None
    quarantine_reasons: list[str] = field(default_factory=list)
    file_rejected: bool = False
    rejection_reason: str = ""
    accepted_records: list[LoadedRecord] = field(default_factory=list)
    accepted_total: float = 0.0
    affordability_placeholder: bool = False


def validate_header(kind: ExtractKind, header: list[str]) -> list[str]:
    return [c for c in REQUIRED_COLUMNS[kind] if c not in header]


def validate_filename(kind: ExtractKind, filename: str) -> bool:
    """Approved naming: betty_<extract>_<yyyymmdd>.csv (UTF-8 CSV/Parquet
    landing-zone rules are operational; naming is checked here)."""
    m = _FILENAME_RE.match(filename or "")
    return bool(m) and m.group(1) == kind.value


def row_hash(row: dict[str, str]) -> str:
    canonical = json.dumps(row, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def placeholder_ratios_required(present_kinds: set[ExtractKind]) -> bool:
    """True when the revenue/affordability extract is missing: every
    downstream brief must flag placeholder affordability ratios."""
    return ExtractKind.REVENUE not in present_kinds


def _num(row: dict[str, str], field_name: str) -> float | None:
    try:
        return float(row.get(field_name, ""))
    except TypeError, ValueError:
        return None


def _parse_date(value: str) -> date | None:
    try:
        return date.fromisoformat((value or "")[:10])
    except ValueError:
        return None


def row_quarantine_reason(
    kind: ExtractKind,
    row: dict[str, str],
    known_accounts: set[str],
    known_skills: set[str],
    *,
    reference_date: date | None = None,
) -> str | None:
    """Return a quarantine reason, or None if the row may load.

    File-level faults (missing columns, duplicate PK, invalid month/RP) are
    handled by ``load_extract`` before this is called.
    """
    extract = _parse_date(row.get("extract_date", ""))
    if extract is None:
        return "invalid extract_date"
    if reference_date is not None and (reference_date - extract).days > STALE_DAYS_MONTHLY:
        return f"stale extract_date {extract} >{STALE_DAYS_MONTHLY}d before {reference_date}"
    if known_accounts and row.get("account_id") and row["account_id"] not in known_accounts:
        return f"unmatched account_id {row['account_id']}"
    if known_skills and row.get("skill_id") and row["skill_id"] not in known_skills:
        return f"unmatched skill_id {row['skill_id']}"
    non_negative = {
        ExtractKind.AP27: ("ap27_revenue", "ambition_headcount"),
        ExtractKind.ATP: ("atp_fte",),
        ExtractKind.MMS: ("expected_revenue",),
        ExtractKind.REVENUE: ("revenue", "headcount_baseline"),
        ExtractKind.MY_SCHEDULING: (),
    }[kind]
    for name in non_negative:
        value = _num(row, name)
        if value is None:
            return f"invalid numeric {name}={row.get(name)!r}"
        if value < 0:
            return f"negative {name}={value}"
    if kind is ExtractKind.ATP and row.get("official_submission_flag", "").lower() not in (
        "true",
        "false",
    ):
        return "official_submission_flag must be boolean"
    if kind is ExtractKind.MY_SCHEDULING:
        if row.get("status") not in ROLE_STATUSES:
            return f"invalid status {row.get('status')!r}"
        ageing = _num(row, "ageing_days")
        if ageing is None or ageing < 0:
            return "ageing_days must be >= 0"
    if kind is ExtractKind.MMS:
        prob = _num(row, "probability")
        if prob is None or not 0.0 <= prob <= 1.0:
            return "probability must be within 0-1"
    if kind is ExtractKind.REVENUE and _num(row, "revenue_growth_rate") is None:
        return "invalid numeric revenue_growth_rate"
    return None


def load_extract(
    kind: ExtractKind,
    rows: list[dict[str, str]],
    provenance: Provenance,
    *,
    known_accounts: set[str] | None = None,
    known_skills: set[str] | None = None,
    prior_total: float | None = None,
    reference_date: date | None = None,
    present_kinds: set[ExtractKind] | None = None,
) -> LoadReport:
    """Validate + load rows into spine records (in-memory; no I/O)."""
    known_accounts = known_accounts or set()
    known_skills = known_skills or set()
    placeholder = placeholder_ratios_required(
        present_kinds if present_kinds is not None else {kind}
    )

    def rejected(reason: str) -> LoadReport:
        return LoadReport(
            kind,
            len(rows),
            0,
            0,
            0.0,
            None,
            [],
            file_rejected=True,
            rejection_reason=reason,
            affordability_placeholder=placeholder,
        )

    if rows:
        missing = validate_header(kind, list(rows[0]))
        # A column missing from any row is a header fault for that file.
        for row in rows[1:]:
            missing = sorted(set(missing) | set(validate_header(kind, list(row))))
        if missing:
            return rejected(f"missing required columns: {missing}")
    seen: set[tuple[str, ...]] = set()
    for row in rows:
        pk = tuple(row.get(c, "") for c in PRIMARY_KEYS[kind])
        if pk in seen:
            return rejected(f"duplicate primary key {pk}")
        seen.add(pk)
        if row.get("rp") not in PILOT_RPS:
            return rejected(f"invalid rp {row.get('rp')!r} outside pilot")
        month_field = _MONTH_FIELDS.get(kind)
        if month_field and not _MONTH_RE.match(row.get(month_field, "")):
            return rejected(f"invalid {month_field} {row.get(month_field)!r}")

    ref = reference_date or _parse_date(provenance.load_timestamp)
    accepted: list[LoadedRecord] = []
    reasons: list[str] = []
    unmatched = 0
    for row in rows:
        reason = row_quarantine_reason(kind, row, known_accounts, known_skills, reference_date=ref)
        if reason:
            pk = "/".join(row.get(c, "?") for c in PRIMARY_KEYS[kind])
            reasons.append(f"{pk}: {reason}")
            unmatched += reason.startswith("unmatched")
        else:
            accepted.append(
                LoadedRecord(
                    dict(row),
                    Provenance(
                        provenance.source_system,
                        provenance.source_file,
                        row.get("extract_date", provenance.extract_date),
                        provenance.load_timestamp,
                        row_hash(row),
                        provenance.owner,
                    ),
                )
            )
    total_field = _TOTAL_FIELD.get(kind)
    accepted_total = (
        round(sum(_num(r.row, total_field) or 0.0 for r in accepted), 2) if total_field else 0.0
    )
    variance = None
    if prior_total:
        variance = round(abs(accepted_total - prior_total) / prior_total * 100, 2)
    return LoadReport(
        kind,
        len(rows),
        len(accepted),
        len(reasons),
        round(unmatched / len(rows) * 100, 2) if rows else 0.0,
        variance,
        reasons,
        accepted_records=accepted,
        accepted_total=accepted_total,
        affordability_placeholder=placeholder,
    )


def synthetic_example() -> list[dict[str, str]]:
    return [
        {
            "account_id": "ACCT-SYN-1",
            "account_name": "Synthetic One",
            "rp": "SAP",
            "cg_lead": "owner-syn",
            "month": "2027-02",
            "ap27_revenue": "1000000",
            "ambition_headcount": "10",
            "strategic_initiative_flag": "true",
            "extract_date": "2027-01-08",
        },
        {
            "account_id": "ACCT-UNKNOWN",
            "account_name": "Planted Mismatch",
            "rp": "Oracle",
            "cg_lead": "owner-syn",
            "month": "2027-02",
            "ap27_revenue": "-5",
            "ambition_headcount": "3",
            "strategic_initiative_flag": "false",
            "extract_date": "2027-01-08",
        },
        {
            "account_id": "ACCT-SYN-2",
            "account_name": "Synthetic Two",
            "rp": "Oracle",
            "cg_lead": "owner-syn",
            "month": "2027-02",
            "ap27_revenue": "500000",
            "ambition_headcount": "4",
            "strategic_initiative_flag": "false",
            "extract_date": "2026-11-01",
        },  # planted stale row
    ]


def synthetic_harness() -> dict[str, LoadReport]:
    """End-to-end synthetic load of every extract kind, planted mismatches."""
    prov = lambda kind: Provenance(  # noqa: E731 - synthetic shorthand
        kind.value,
        f"betty_{kind.value}_20270108.csv",
        "2027-01-08",
        "2027-01-10T00:00:00Z",
        "",
        "TP&O load owner",
    )
    accounts, skills = {"ACCT-SYN-1", "ACCT-SYN-2"}, {"SK-SYN-1", "SK-SYN-2"}
    present = set(ExtractKind) - {ExtractKind.REVENUE}  # revenue missing on purpose
    return {
        "ap27": load_extract(
            ExtractKind.AP27,
            synthetic_example(),
            prov(ExtractKind.AP27),
            prior_total=12.0,
            known_accounts=accounts,
            known_skills=skills,
            present_kinds=present,
        ),
        "atp": load_extract(
            ExtractKind.ATP,
            [
                {
                    "atp_line_id": "ATP-1",
                    "rp": "SAP",
                    "skill_id": "SK-SYN-1",
                    "skill_name": "Synthetic skill",
                    "month": "2027-02",
                    "atp_fte": "9",
                    "official_submission_flag": "true",
                    "submission_date": "2027-01-08",
                    "extract_date": "2027-01-08",
                },
                {
                    "atp_line_id": "ATP-2",
                    "rp": "Oracle",
                    "skill_id": "SK-UNKNOWN",
                    "skill_name": "Planted mismatch",
                    "month": "2027-02",
                    "atp_fte": "2",
                    "official_submission_flag": "maybe",
                    "submission_date": "2027-01-08",
                    "extract_date": "2027-01-08",
                },
            ],
            prov(ExtractKind.ATP),
            known_accounts=accounts,
            known_skills=skills,
            present_kinds=present,
        ),
        "myscheduling": load_extract(
            ExtractKind.MY_SCHEDULING,
            [
                {
                    "role_id": "ROLE-1",
                    "account_id": "ACCT-SYN-1",
                    "rp": "SAP",
                    "skill_id": "SK-SYN-1",
                    "level": "L3",
                    "location": "SG",
                    "channel": "buy",
                    "open_date": "2026-12-09",
                    "ageing_days": "30",
                    "status": "open",
                    "extract_date": "2027-01-08",
                }
            ],
            prov(ExtractKind.MY_SCHEDULING),
            known_accounts=accounts,
            known_skills=skills,
            present_kinds=present,
        ),
        "mms": load_extract(
            ExtractKind.MMS,
            [
                {
                    "opportunity_id": "OPP-1",
                    "account_id": "ACCT-SYN-1",
                    "rp": "SAP",
                    "stage": "qualify",
                    "expected_revenue": "100000",
                    "expected_start_month": "2027-03",
                    "probability": "1.5",
                    "extract_date": "2027-01-08",
                }
            ],
            prov(ExtractKind.MMS),
            known_accounts=accounts,
            known_skills=skills,
            present_kinds=present,
        ),
    }


def _self_check() -> None:
    assert validate_filename(ExtractKind.AP27, "betty_ap27_20270108.csv")
    assert not validate_filename(ExtractKind.AP27, "ap27.csv")
    reports = synthetic_harness()
    ap27 = reports["ap27"]
    assert (ap27.rows_received, ap27.rows_accepted, ap27.rows_quarantined) == (3, 1, 2)
    assert ap27.unmatched_join_pct == 33.33 and ap27.variance_vs_prior_pct == 16.67
    assert ap27.affordability_placeholder is True  # revenue extract missing
    assert ap27.accepted_records[0].provenance.row_hash == row_hash(ap27.accepted_records[0].row)
    assert reports["atp"].rows_accepted == 1 and reports["atp"].rows_quarantined == 1
    assert reports["myscheduling"].rows_accepted == 1
    assert reports["mms"].rows_quarantined == 1  # probability > 1
    prov = Provenance(
        "ap27",
        "betty_ap27_20270108.csv",
        "2027-01-08",
        "2027-01-10T00:00:00Z",
        "",
        "TP&O load owner",
    )
    rows = synthetic_example()
    assert load_extract(ExtractKind.AP27, [*rows, rows[0]], prov).file_rejected
    bad_rp = [dict(rows[0], rp="Other")]
    assert load_extract(ExtractKind.AP27, bad_rp, prov).file_rejected
    bad_month = [dict(rows[0], month="2027-13")]
    assert load_extract(ExtractKind.AP27, bad_month, prov).file_rejected
    missing = [{k: v for k, v in rows[0].items() if k != "rp"}]
    assert load_extract(ExtractKind.AP27, missing, prov).file_rejected
    assert placeholder_ratios_required({ExtractKind.REVENUE}) is False
    logger.info("spine-loading self-check OK")
    for name, report in reports.items():
        logger.info(
            "%s %s %s %s %s placeholder= %s",
            name,
            report.rows_received,
            report.rows_accepted,
            report.rows_quarantined,
            report.quarantine_reasons,
            report.affordability_placeholder,
        )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    _self_check()
