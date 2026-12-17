"""Betty Phase 3 - AWS deployment scaffold. Synthetic data only, no cloud calls.

Implements: landing-zone naming, extract validation (reject vs quarantine),
release-gate evaluation. TODO: wire object storage / secret manager / IAM
behind these pure functions; never put credentials in this repo.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

EXTRACT_SCHEMAS: dict[str, list[str]] = {
    "ap27": ["account_id", "account_name", "rp", "cg_lead", "month",
             "ap27_revenue", "ambition_headcount", "extract_date"],
    "atp": ["atp_line_id", "rp", "skill_id", "skill_name", "month",
            "atp_fte", "official_submission_flag", "extract_date"],
    "open_roles": ["role_id", "account_id", "rp", "skill_id", "level",
                   "location", "channel", "open_date", "ageing_days",
                   "status", "extract_date"],
    "mms": ["opportunity_id", "account_id", "rp", "stage",
            "expected_revenue", "expected_start_month", "probability",
            "extract_date"],
    "revenue": ["rp", "month", "revenue", "revenue_growth_rate",
                "headcount_baseline", "extract_date"],
}
PRIMARY_KEYS = {"atp": "atp_line_id", "open_roles": "role_id", "mms": "opportunity_id"}
PILOT_RPS = {"rp_sap", "rp_oracle"}
DENYLISTED_COLUMNS = {"salary", "compensation", "payroll", "person_name"}
FILENAME_RE = re.compile(r"^betty_(?P<extract>[a-z_]+)_(?P<date>\d{8})\.csv$")


def landing_key(extract: str, yyyymmdd: str) -> str:
    """Approved landing-zone key for one extract cycle."""
    if extract not in EXTRACT_SCHEMAS:
        raise ValueError(f"unknown extract: {extract}")
    return f"landing/{extract}/betty_{extract}_{yyyymmdd}.csv"


@dataclass
class LoadReport:
    extract: str
    received: int = 0
    accepted: int = 0
    quarantined: list[dict] = field(default_factory=list)
    rejected_reason: str | None = None

    @property
    def unmatched_pct(self) -> float:
        return 100.0 * len(self.quarantined) / self.received if self.received else 0.0


def row_hash(row: dict) -> str:
    return hashlib.sha256(repr(sorted(row.items())).encode()).hexdigest()[:16]


def validate_extract(extract: str, filename: str, rows: list[dict]) -> LoadReport:
    """Reject whole file vs quarantine row, per prep-note section 5."""
    report = LoadReport(extract=extract, received=len(rows))
    m = FILENAME_RE.match(filename)
    if not m or m.group("extract") != extract:
        report.rejected_reason = f"bad filename: {filename}"
        return report
    required = EXTRACT_SCHEMAS[extract]
    if rows:
        cols = set(rows[0])
        if DENYLISTED_COLUMNS & cols:
            report.rejected_reason = f"denylisted columns: {sorted(DENYLISTED_COLUMNS & cols)}"
            return report
        if missing := [c for c in required if c not in cols]:
            report.rejected_reason = f"missing columns: {missing}"
            return report
    pk = PRIMARY_KEYS.get(extract)
    if pk:
        seen = [r[pk] for r in rows]
        if len(seen) != len(set(seen)):
            report.rejected_reason = f"duplicate primary key: {pk}"
            return report
    for row in rows:
        reason = None
        if row.get("rp") not in PILOT_RPS:
            reason = "rp outside pilot set"
        elif any(isinstance(row.get(k), (int, float)) and row[k] < 0
                 for k in ("atp_fte", "ap27_revenue", "ageing_days")):
            reason = "negative value"
        if reason:
            report.quarantined.append({"row": row, "reason": reason, "row_hash": row_hash(row)})
        else:
            report.accepted += 1
    return report


@dataclass
class ReleaseGates:
    staging_verified: bool
    same_digest: bool
    backup_verified: bool
    rollback_rehearsed: bool
    approver_named: bool

    def blockers(self) -> list[str]:
        return [name for name, ok in vars(self).items() if not ok]


if __name__ == "__main__":
    rows = [
        {"atp_line_id": "atp_1", "rp": "rp_sap", "skill_id": "skill_sap_abap",
         "skill_name": "ABAP", "month": "2027-02", "atp_fte": 10,
         "official_submission_flag": True, "extract_date": "2027-01-08"},
        {"atp_line_id": "atp_2", "rp": "rp_unknown", "skill_id": "skill_x",
         "skill_name": "X", "month": "2027-02", "atp_fte": 3,
         "official_submission_flag": False, "extract_date": "2027-01-08"},
    ]
    print("landing key:", landing_key("atp", "20270108"))
    report = validate_extract("atp", "betty_atp_20270108.csv", rows)
    print(report)
    assert report.accepted == 1 and len(report.quarantined) == 1
    gates = ReleaseGates(True, True, False, True, True)
    print("release blockers:", gates.blockers())
    assert gates.blockers() == ["backup_verified"]  # unverified backup refuses switch
    print("OK")
