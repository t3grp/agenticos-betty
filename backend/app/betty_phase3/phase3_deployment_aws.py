"""Betty Phase 3 - AWS deployment. Synthetic data only, no cloud calls.

Pure-Python reference implementation of the deployment contract:
landing-zone naming, extract validation (reject whole file vs quarantine
row, never silently coerce), provenance/spine records, stale-extract
detection, secret-pattern scanning, IAM checklist evaluation, and
staging->production release gates. Real object storage / secret manager /
IAM clients plug in behind these functions; credentials never live here.
Agents draft; named owners sign off. No autonomous commits.
"""

import hashlib
import logging
import re
from dataclasses import dataclass, field
from datetime import date

logger = logging.getLogger(__name__)

EXTRACT_SCHEMAS: dict[str, list[str]] = {
    "ap27": [
        "account_id",
        "account_name",
        "rp",
        "cg_lead",
        "month",
        "ap27_revenue",
        "ambition_headcount",
        "extract_date",
    ],
    "atp": [
        "atp_line_id",
        "rp",
        "skill_id",
        "skill_name",
        "month",
        "atp_fte",
        "official_submission_flag",
        "extract_date",
    ],
    "open_roles": [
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
    ],
    "mms": [
        "opportunity_id",
        "account_id",
        "rp",
        "stage",
        "expected_revenue",
        "expected_start_month",
        "probability",
        "extract_date",
    ],
    "revenue": [
        "rp",
        "month",
        "revenue",
        "revenue_growth_rate",
        "headcount_baseline",
        "extract_date",
    ],
}
PRIMARY_KEYS = {"atp": "atp_line_id", "open_roles": "role_id", "mms": "opportunity_id"}
PILOT_RPS = {"rp_sap", "rp_oracle"}
DENYLISTED_COLUMNS = {
    "salary",
    "compensation",
    "payroll",
    "person_name",
    "base_pay",
    "bonus",
    "national_id",
}
FILENAME_RE = re.compile(r"^betty_(?P<extract>[a-z_]+)_(?P<date>\d{8})\.csv$")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
STATUSES = {"open", "filled", "cancelled"}
NON_NEGATIVE = (
    "atp_fte",
    "ap27_revenue",
    "ageing_days",
    "expected_revenue",
    "revenue",
    "ambition_headcount",
    "headcount_baseline",
)
STALE_DAYS_MONTHLY = 35
# Patterns that must never appear in repo/config text (values, not key names).
SECRET_PATTERNS = [
    re.compile(r"AKIA[0-9A-Z]{16}"),  # AWS access key id
    re.compile(r"-----BEGIN (?:RSA |EC )?PRIVATE KEY-----"),
    re.compile(r"(?i)(?:password|secret|api[_-]?key)\s*[:=]\s*['\"][^'\"]{8,}['\"]"),
]
DIGEST_RE = re.compile(r"^sha256:[0-9a-f]{64}$")


def _parse_yyyymmdd(value: str) -> date:
    if not re.fullmatch(r"\d{8}", value or ""):
        raise ValueError(f"expected yyyymmdd, got {value!r}")
    return date(int(value[:4]), int(value[4:6]), int(value[6:8]))  # raises if invalid


def landing_key(extract: str, yyyymmdd: str) -> str:
    """Approved landing-zone key for one extract cycle (one prefix per extract)."""
    if extract not in EXTRACT_SCHEMAS:
        raise ValueError(f"unknown extract: {extract}")
    _parse_yyyymmdd(yyyymmdd)
    return f"landing/{extract}/betty_{extract}_{yyyymmdd}.csv"


def output_key(kind: str, yyyymmdd: str) -> str:
    """Brief output lives under a separate prefix/policy from the landing zone."""
    if kind not in {"briefs", "spine_snapshot", "exceptions"}:
        raise ValueError(f"unknown output kind: {kind}")
    _parse_yyyymmdd(yyyymmdd)
    return f"output/{kind}/{yyyymmdd}/"


@dataclass
class LoadReport:
    extract: str
    received: int = 0
    accepted: int = 0
    quarantined: list[dict] = field(default_factory=list)
    rejected_reason: str | None = None
    owner: str = "planning_lead_role"

    @property
    def unmatched_pct(self) -> float:
        return 100.0 * len(self.quarantined) / self.received if self.received else 0.0

    def summary(self) -> dict:
        return {
            "extract": self.extract,
            "received": self.received,
            "accepted": self.accepted,
            "quarantined": len(self.quarantined),
            "unmatched_pct": round(self.unmatched_pct, 2),
            "rejected_reason": self.rejected_reason,
            "owner": self.owner,
        }


def row_hash(row: dict) -> str:
    return hashlib.sha256(repr(sorted(row.items())).encode()).hexdigest()[:16]


def _row_problem(row: dict, as_of: date | None) -> str | None:
    if row.get("rp") not in PILOT_RPS:
        return "rp outside pilot set"
    for key in ("month", "expected_start_month"):
        if key in row and not MONTH_RE.match(str(row[key])):
            return f"invalid month: {row[key]!r}"
    for key in NON_NEGATIVE:
        value = row.get(key)
        if isinstance(value, bool) or (value is not None and not isinstance(value, (int, float))):
            return f"non-numeric {key}: {value!r}"
        if isinstance(value, (int, float)) and value < 0:
            return f"negative {key}"
    prob = row.get("probability")
    if prob is not None and not (isinstance(prob, (int, float)) and 0 <= prob <= 1):
        return "probability outside 0-1"
    if "status" in row and row["status"] not in STATUSES:
        return f"invalid status: {row['status']!r}"
    if as_of is not None and row.get("extract_date"):
        try:
            extracted = date.fromisoformat(str(row["extract_date"]))
        except ValueError:
            return f"invalid extract_date: {row['extract_date']!r}"
        if (as_of - extracted).days > STALE_DAYS_MONTHLY:
            return f"stale extract (>{STALE_DAYS_MONTHLY} days)"
    return None


def validate_extract(
    extract: str,
    filename: str,
    rows: list[dict],
    as_of: date | None = None,
    owner: str = "planning_lead_role",
) -> LoadReport:
    """Reject whole file vs quarantine row. Never silently coerce values."""
    if extract not in EXTRACT_SCHEMAS:
        raise ValueError(f"unknown extract: {extract}")
    report = LoadReport(extract=extract, received=len(rows), owner=owner)
    m = FILENAME_RE.match(filename)
    if not m or m.group("extract") != extract:
        report.rejected_reason = f"bad filename: {filename}"
        return report
    try:
        _parse_yyyymmdd(m.group("date"))
    except ValueError:
        report.rejected_reason = f"bad filename date: {filename}"
        return report
    if not rows:
        report.rejected_reason = "empty extract"
        return report
    required = EXTRACT_SCHEMAS[extract]
    for row in rows:  # schema/denylist checked on every row, case-insensitively
        cols = {str(c).lower() for c in row}
        if DENYLISTED_COLUMNS & cols:
            report.rejected_reason = f"denylisted columns: {sorted(DENYLISTED_COLUMNS & cols)}"
            return report
        if missing := [c for c in required if c not in row]:
            report.rejected_reason = f"missing columns: {missing}"
            return report
    pk = PRIMARY_KEYS.get(extract)
    if pk:
        seen = [r[pk] for r in rows]
        if len(seen) != len(set(seen)):
            report.rejected_reason = f"duplicate primary key: {pk}"
            return report
    for row in rows:
        reason = _row_problem(row, as_of)
        if reason:
            report.quarantined.append(
                {"row": row, "reason": reason, "row_hash": row_hash(row), "owner": owner}
            )
        else:
            report.accepted += 1
    return report


def spine_record(
    row: dict, *, source_system: str, source_file: str, load_timestamp: str, owner: str
) -> dict:
    """Attach provenance + Option A composite key + Option B surrogate id."""
    composite = "+".join(
        str(row.get(k, "")) for k in ("rp", "skill_id", "month", "account_id") if row.get(k)
    )
    surrogate = "spine_" + hashlib.sha256(f"{composite}|{row_hash(row)}".encode()).hexdigest()[:12]
    return {
        **row,
        "source_system": source_system,
        "source_file": source_file,
        "extract_date": row.get("extract_date"),
        "load_timestamp": load_timestamp,
        "owner": owner,
        "row_hash": row_hash(row),
        "composite_key": composite,
        "spine_line_id": surrogate,
    }


def scan_for_secrets(text: str) -> list[str]:
    """Return names of secret patterns found; empty list means clean."""
    names = ["aws_access_key_id", "private_key_block", "inline_credential"]
    return [n for n, p in zip(names, SECRET_PATTERNS) if p.search(text)]


IAM_CHECKLIST = (
    "least_privilege_per_job",
    "landing_write_only_ingest",
    "separate_policies_landing_spine_briefs",
    "no_public_access",
    "encryption_at_rest_and_in_transit",
    "oidc_ci_no_static_keys",
    "secret_manager_rotation_documented",
)


def iam_checklist_gaps(attested: dict[str, bool]) -> list[str]:
    return [item for item in IAM_CHECKLIST if not attested.get(item)]


@dataclass
class ReleaseGates:
    staging_verified: bool
    same_digest: bool
    backup_verified: bool
    rollback_rehearsed: bool
    approver_named: bool
    staging_digest: str = ""
    production_digest: str = ""

    def blockers(self) -> list[str]:
        out = [
            name
            for name in (
                "staging_verified",
                "same_digest",
                "backup_verified",
                "rollback_rehearsed",
                "approver_named",
            )
            if not getattr(self, name)
        ]
        if (
            (self.staging_digest or self.production_digest)
            and not (
                DIGEST_RE.match(self.staging_digest)
                and self.staging_digest == self.production_digest
            )
            and "same_digest" not in out
        ):
            out.append("same_digest")
        return out

    @property
    def may_promote(self) -> bool:
        return not self.blockers()


@dataclass
class DecisionLog:
    """Append-only sign-off log; agents draft, owners sign off."""

    entries: list[dict] = field(default_factory=list)

    def append(
        self, *, owner_role: str, sign_off: bool, timestamp: str, rationale: str, subject: str
    ) -> dict:
        if not owner_role or not rationale or not subject:
            raise ValueError("owner_role, rationale and subject are required")
        entry = {
            "seq": len(self.entries) + 1,
            "owner_role": owner_role,
            "sign_off": bool(sign_off),
            "timestamp": timestamp,
            "rationale": rationale,
            "subject": subject,
        }
        self.entries.append(entry)
        return entry


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    rows = [
        {
            "atp_line_id": "atp_1",
            "rp": "rp_sap",
            "skill_id": "skill_sap_abap",
            "skill_name": "ABAP",
            "month": "2027-02",
            "atp_fte": 10,
            "official_submission_flag": True,
            "extract_date": "2027-01-08",
        },
        {
            "atp_line_id": "atp_2",
            "rp": "rp_unknown",
            "skill_id": "skill_x",
            "skill_name": "X",
            "month": "2027-02",
            "atp_fte": 3,
            "official_submission_flag": False,
            "extract_date": "2027-01-08",
        },
        {
            "atp_line_id": "atp_3",
            "rp": "rp_oracle",
            "skill_id": "skill_oracle_fusion",
            "skill_name": "Fusion",
            "month": "2027-13",
            "atp_fte": -1,
            "official_submission_flag": True,
            "extract_date": "2026-11-01",
        },
    ]
    logger.info("landing key: %s", landing_key("atp", "20270108"))
    report = validate_extract("atp", "betty_atp_20270108.csv", rows, as_of=date(2027, 1, 10))
    logger.info("%s %s", report.summary(), [q["reason"] for q in report.quarantined])
    assert report.accepted == 1 and len(report.quarantined) == 2
    assert all(q["owner"] and q["row_hash"] for q in report.quarantined)
    # Whole-file rejects: denylisted column, duplicate PK, bad/empty file.
    bad = [dict(rows[0], salary=1)]
    assert "denylisted" in (
        validate_extract("atp", "betty_atp_20270108.csv", bad).rejected_reason or ""
    )
    assert "duplicate" in (
        validate_extract("atp", "betty_atp_20270108.csv", [rows[0], rows[0]]).rejected_reason or ""
    )
    assert validate_extract("atp", "betty_atp_20270108.csv", []).rejected_reason == "empty extract"
    assert validate_extract("atp", "betty_atp_20271340.csv", rows).rejected_reason
    # MMS probability + open-role status domain checks quarantine, not coerce.
    mms = [
        {
            "opportunity_id": "opp_1",
            "account_id": "acct_alpha",
            "rp": "rp_sap",
            "stage": "qualify",
            "expected_revenue": 100,
            "expected_start_month": "2027-03",
            "probability": 1.5,
            "extract_date": "2027-01-08",
        }
    ]
    assert validate_extract("mms", "betty_mms_20270108.csv", mms).quarantined
    rec = spine_record(
        rows[0],
        source_system="synthetic",
        source_file="betty_atp_20270108.csv",
        load_timestamp="2027-01-08T00:00:00Z",
        owner="rp_lead_role",
    )
    assert rec["composite_key"] == "rp_sap+skill_sap_abap+2027-02" and rec["spine_line_id"]
    assert scan_for_secrets("region = example\n") == []
    assert iam_checklist_gaps(dict.fromkeys(IAM_CHECKLIST, True)) == []
    assert iam_checklist_gaps({}) == list(IAM_CHECKLIST)
    digest = "sha256:" + "a" * 64
    gates = ReleaseGates(True, True, False, True, True, digest, digest)
    logger.info("release blockers: %s", gates.blockers())
    assert gates.blockers() == ["backup_verified"] and not gates.may_promote
    assert ReleaseGates(True, True, True, True, True, digest, digest).may_promote
    assert (
        "same_digest"
        in ReleaseGates(True, True, True, True, True, digest, "sha256:" + "b" * 64).blockers()
    )
    log = DecisionLog()
    log.append(
        owner_role="release_owner_role",
        sign_off=True,
        timestamp="2027-01-08T00:00:00Z",
        rationale="synthetic drill",
        subject="staging digest promotion",
    )
    assert log.entries[0]["seq"] == 1
    logger.info("OK")
