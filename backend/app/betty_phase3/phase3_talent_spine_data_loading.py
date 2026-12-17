"""Betty Phase 3 scaffold: talent spine data loading.

Pure Python, synthetic examples only, no external calls, no client data.
No payroll/compensation fields; person refs pseudonymised.
Spec: ../specs/phase3-talent-spine-data-loading.md
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum

PILOT_RPS = frozenset({"SAP", "Oracle"})
STALE_DAYS_MONTHLY = 35


class ExtractKind(Enum):
    AP27 = "ap27"
    ATP = "atp"
    MY_SCHEDULING = "myscheduling"
    MMS = "mms"
    REVENUE = "revenue"


REQUIRED_COLUMNS: dict[ExtractKind, tuple[str, ...]] = {
    ExtractKind.AP27: ("account_id", "account_name", "rp", "cg_lead", "month",
                       "ap27_revenue", "ambition_headcount",
                       "strategic_initiative_flag", "extract_date"),
    ExtractKind.ATP: ("atp_line_id", "rp", "skill_id", "skill_name", "month",
                      "atp_fte", "official_submission_flag", "submission_date",
                      "extract_date"),
    ExtractKind.MY_SCHEDULING: ("role_id", "account_id", "rp", "skill_id", "level",
                                "location", "channel", "open_date", "ageing_days",
                                "status", "extract_date"),
    ExtractKind.MMS: ("opportunity_id", "account_id", "rp", "stage",
                      "expected_revenue", "expected_start_month", "probability",
                      "extract_date"),
    ExtractKind.REVENUE: ("rp", "month", "revenue", "revenue_growth_rate",
                          "headcount_baseline", "extract_date"),
}


@dataclass(frozen=True)
class Provenance:
    source_system: str
    source_file: str
    extract_date: str
    load_timestamp: str
    row_hash: str
    owner: str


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


def validate_header(kind: ExtractKind, header: list[str]) -> list[str]:
    """Return missing required columns; non-empty => reject whole file."""
    return [c for c in REQUIRED_COLUMNS[kind] if c not in header]


def row_quarantine_reason(kind: ExtractKind, row: dict[str, str],
                          known_accounts: set[str], known_skills: set[str]) -> str | None:
    """Quarantine (not reject) unmatched/negative/stale rows. Stub."""
    raise NotImplementedError("TODO: per spec section 5; stale >35d monthly")


def load_extract(kind: ExtractKind, rows: list[dict[str, str]],
                 provenance: Provenance) -> LoadReport:
    """Validate + load into spine. Stub: no I/O in scaffold."""
    raise NotImplementedError("TODO: duplicate PK / invalid month-RP => reject file")


def synthetic_example() -> list[dict[str, str]]:
    return [
        {"account_id": "ACCT-SYN-1", "account_name": "Synthetic One", "rp": "SAP",
         "cg_lead": "owner-syn", "month": "2027-02", "ap27_revenue": "1000000",
         "ambition_headcount": "10", "strategic_initiative_flag": "true",
         "extract_date": "2027-01-08"},
        {"account_id": "ACCT-UNKNOWN", "account_name": "Planted Mismatch", "rp": "Oracle",
         "cg_lead": "owner-syn", "month": "2027-02", "ap27_revenue": "-5",
         "ambition_headcount": "3", "strategic_initiative_flag": "false",
         "extract_date": "2027-01-08"},
    ]


if __name__ == "__main__":
    rows = synthetic_example()
    print(validate_header(ExtractKind.AP27, list(rows[0])), len(rows))
