"""Betty Phase 3 security review. Synthetic data only, stdlib only.

Implements SEC-01..SEC-10 from betty-docs/phase3/phase3-security-review.md
over in-memory records. Agents draft; a named role owner signs off before any
commitment. No network, no secrets, no real person/client data.

Dispositions: ``reject`` (whole file/load), ``quarantine`` (row held out),
``block`` (gate/commitment blocked), ``warn`` (visible placeholder/notice).
"""

import hashlib
import json
import logging
import re
from dataclasses import asdict, dataclass
from datetime import date
from typing import Any

logger = logging.getLogger(__name__)

FORBIDDEN_FIELDS = {
    "payroll",
    "compensation",
    "salary",
    "person_name",
    "email",
    "person_email",
    "full_name",
    "bank_account",
}
VALID_RPS = {"SAP", "Oracle"}
SEVERITIES = {"critical", "high", "medium", "low"}
SIGN_OFF_OWNERS = {  # by role only, never personal names
    "buy": "RP",
    "build": "Engine Lead",
    "affordability": "TSC/Finance",
    "account_ambition": "CG Lead",
    "scouting_connecting": "Scout/Connector",
    "mapping_tables": "TP&O",
}
FILENAME_RE = re.compile(r"^betty_[a-z0-9_]+_\d{8}\.csv$")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
PERSON_REF_RE = re.compile(r"^PSEUDO-[A-Za-z0-9_-]+$")
SECRET_VALUE_RE = re.compile(
    r"(?i)\b(api[_-]?key|password|secret|token)\s*[:=]\s*(?!vault:)[^\s'\"]{4,}"
)
NEGATIVE_QUARANTINE_FIELDS = (
    "atp_fte",
    "demand_fte",
    "ap27_revenue",
    "revenue",
    "expected_revenue",
    "headcount",
)
REQUIRED_COLUMNS = {
    "ambition_line": {"account_id", "rp", "skill_id", "month"},
    "atp_line": {"rp", "skill_id", "month", "atp_fte"},
    "open_role": {"role_id", "rp", "skill_id"},
    "booked_reinventor": {"role_id", "person_ref"},
    "decision": {"decision_id"},
}


@dataclass(frozen=True)
class Finding:
    control: str
    severity: str
    detail: str
    disposition: str = "block"
    owner_role: str = "TP&O"

    def __post_init__(self) -> None:
        if self.severity not in SEVERITIES:
            raise ValueError(f"invalid severity {self.severity!r}")
        if self.disposition not in {"reject", "quarantine", "block", "warn"}:
            raise ValueError(f"invalid disposition {self.disposition!r}")


@dataclass
class Record:
    entity: str
    fields: dict
    source_system: str = ""
    extract_date: str = ""  # YYYY-MM-DD
    owner_role: str = ""
    signed_off: bool = False
    committed: bool = False
    load_timestamp: str = ""
    stored_row_hash: str = ""
    filename: str = ""
    mapping_version: str = ""
    mapping_owner_role: str = ""
    reverse_lookup_present: bool = False

    def row_hash(self) -> str:
        payload = json.dumps(self.fields, sort_keys=True, default=str).encode()
        return hashlib.sha256(payload).hexdigest()

    def composite_key(self) -> tuple | None:
        """Option A join key rp+skill_id+month[+account_id]; None if not a line."""
        f = self.fields
        if {"rp", "skill_id", "month"} <= set(f):
            return (f["rp"], f["skill_id"], f["month"], f.get("account_id", ""))
        return None


def _parse_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value)
    except TypeError, ValueError:
        return None


def scan_text_for_secrets(text: str) -> list[Finding]:
    """SEC-08: vault references (``vault:<name>``) pass; raw values fail."""
    if not isinstance(text, str):
        raise TypeError("text must be str")
    return (
        [
            Finding(
                "SEC-08",
                "critical",
                "possible raw secret value; use a vault reference only",
                "reject",
                "Admin",
            )
        ]
        if SECRET_VALUE_RE.search(text)
        else []
    )


def review(
    records: list[Record],
    today: date,
    affordability_loaded: bool,
    known_account_ids: set[str] | None = None,
    known_skill_ids: set[str] | None = None,
    stale_days: int = 35,
) -> list[Finding]:
    if not isinstance(today, date):
        raise TypeError("today must be a date")
    if stale_days < 0:
        raise ValueError("stale_days must be >= 0")
    findings: list[Finding] = []
    seen_keys: dict[tuple, str] = {}
    for r in records:
        if not isinstance(r, Record) or not isinstance(r.fields, dict):
            raise TypeError("records must be Record objects with dict fields")
        keys = {str(k).lower() for k in r.fields}
        bad = FORBIDDEN_FIELDS & keys
        if bad:  # SEC-01
            findings.append(
                Finding(
                    "SEC-01", "critical", f"{r.entity}: forbidden fields {sorted(bad)}", "reject"
                )
            )
        # SEC-02 pseudonymisation
        if r.reverse_lookup_present:
            findings.append(
                Finding(
                    "SEC-02", "critical", f"{r.entity}: reverse lookup present in spine", "reject"
                )
            )
        if "person_ref" in r.fields and not PERSON_REF_RE.match(str(r.fields["person_ref"])):
            findings.append(
                Finding(
                    "SEC-02", "critical", f"{r.entity}: person_ref is not pseudonymised", "reject"
                )
            )
        if any(
            isinstance(v, str) and "@" in v and "." in v.split("@")[-1] for v in r.fields.values()
        ):
            findings.append(
                Finding("SEC-02", "critical", f"{r.entity}: email-like value present", "reject")
            )
        # SEC-03 provenance (100% required)
        if not (r.source_system and r.extract_date and r.owner_role):
            findings.append(
                Finding("SEC-03", "high", f"{r.entity}: missing provenance", "quarantine")
            )
        # SEC-04 draft-only agents
        if r.committed and not r.signed_off:
            findings.append(
                Finding(
                    "SEC-04",
                    "critical",
                    f"{r.entity}: committed without role-owner sign-off",
                    "block",
                )
            )
        # SEC-05 landing-zone filename
        if r.filename and not FILENAME_RE.match(r.filename):
            findings.append(
                Finding(
                    "SEC-05",
                    "high",
                    f"{r.entity}: filename {r.filename!r} not betty_<extract>_<yyyymmdd>.csv",
                    "reject",
                )
            )
        # SEC-06 reject: missing columns / duplicate PK / invalid rp/month
        required = REQUIRED_COLUMNS.get(r.entity, set())
        missing = sorted(required - set(r.fields))
        if missing:
            findings.append(
                Finding("SEC-06", "high", f"{r.entity}: missing columns {missing}", "reject")
            )
        rp = r.fields.get("rp")
        if rp is not None and rp not in VALID_RPS:
            findings.append(Finding("SEC-06", "high", f"{r.entity}: invalid rp {rp!r}", "reject"))
        month = r.fields.get("month")
        if month is not None and not MONTH_RE.match(str(month)):
            findings.append(
                Finding("SEC-06", "high", f"{r.entity}: invalid month {month!r}", "reject")
            )
        key = r.composite_key()
        if key is not None:
            if key in seen_keys:
                findings.append(
                    Finding(
                        "SEC-06", "high", f"{r.entity}: duplicate composite key {key}", "reject"
                    )
                )
            seen_keys[key] = r.entity
        # SEC-06 quarantine: unmatched / negative / stale
        if known_account_ids is not None and r.fields.get("account_id") not in (
            None,
            *known_account_ids,
        ):
            findings.append(
                Finding("SEC-06", "medium", f"{r.entity}: unmatched account_id", "quarantine")
            )
        if known_skill_ids is not None and r.fields.get("skill_id") not in (None, *known_skill_ids):
            findings.append(
                Finding("SEC-06", "medium", f"{r.entity}: unmatched skill_id", "quarantine")
            )
        for name in NEGATIVE_QUARANTINE_FIELDS:
            v = r.fields.get(name)
            if isinstance(v, bool):
                findings.append(
                    Finding(
                        "SEC-06",
                        "medium",
                        f"{r.entity}: {name} must be numeric, not boolean",
                        "quarantine",
                    )
                )
            elif isinstance(v, (int, float)) and v < 0:
                findings.append(
                    Finding("SEC-06", "medium", f"{r.entity}: negative {name}", "quarantine")
                )
        if r.extract_date:
            parsed = _parse_date(r.extract_date)
            if parsed is None:
                findings.append(
                    Finding(
                        "SEC-06",
                        "high",
                        f"{r.entity}: invalid extract_date {r.extract_date!r}",
                        "reject",
                    )
                )
            elif (today - parsed).days > stale_days:
                findings.append(
                    Finding(
                        "SEC-06",
                        "medium",
                        f"{r.entity}: extract {(today - parsed).days}d stale",
                        "quarantine",
                    )
                )
            elif parsed > today:
                findings.append(
                    Finding(
                        "SEC-06", "medium", f"{r.entity}: extract_date in the future", "quarantine"
                    )
                )
        # SEC-07 mapping tables versioned, TP&O-owned (when mapping info supplied)
        if (r.mapping_version or r.mapping_owner_role) and (
            not r.mapping_version or r.mapping_owner_role != SIGN_OFF_OWNERS["mapping_tables"]
        ):
            findings.append(
                Finding(
                    "SEC-07",
                    "medium",
                    f"{r.entity}: mapping table unversioned or not TP&O-owned",
                    "block",
                )
            )
        # SEC-08 secrets in field values
        for v in r.fields.values():
            if isinstance(v, str):
                findings.extend(scan_text_for_secrets(v))
        # SEC-09 tamper evidence
        if r.stored_row_hash and r.stored_row_hash != r.row_hash():
            findings.append(
                Finding(
                    "SEC-09",
                    "high",
                    f"{r.entity}: row hash mismatch (tamper evidence)",
                    "quarantine",
                )
            )
        if r.committed and not r.load_timestamp:
            findings.append(
                Finding(
                    "SEC-09",
                    "medium",
                    f"{r.entity}: committed record missing load timestamp",
                    "block",
                )
            )
    if not affordability_loaded:  # SEC-10
        findings.append(
            Finding(
                "SEC-10",
                "medium",
                "affordability placeholder must flag in every brief",
                "warn",
                SIGN_OFF_OWNERS["affordability"],
            )
        )
    return findings


def gate(findings: list[Finding], accepted_risk_controls: set[str] | None = None) -> str:
    """HOLD on any critical/high; mediums need accepted-risk sign-off by control."""
    accepted = accepted_risk_controls or set()
    if any(f.severity in {"critical", "high"} for f in findings):
        return "HOLD"
    if any(f.severity == "medium" and f.control not in accepted for f in findings):
        return "HOLD"
    return "PASS"


def synthetic_clean() -> list[Record]:
    ok: dict[str, Any] = {
        "source_system": "synthetic",
        "extract_date": "2027-01-08",
        "owner_role": "TP&O",
        "filename": "betty_atp_20270108.csv",
        "mapping_version": "v1",
        "mapping_owner_role": "TP&O",
        "load_timestamp": "2027-01-08T00:00:00Z",
    }
    recs = [
        Record(
            "ambition_line",
            {
                "account_id": "ACC-001",
                "rp": "SAP",
                "skill_id": "SK-01",
                "month": "2027-02",
                "demand_fte": 4.0,
            },
            **ok,
        ),
        Record("booked_reinventor", {"role_id": "ROLE-001", "person_ref": "PSEUDO-001"}, **ok),
        Record("decision", {"decision_id": "DEC-001"}, signed_off=True, committed=True, **ok),
    ]
    for r in recs:
        r.stored_row_hash = r.row_hash()
    return recs


def synthetic_planted() -> list[Record]:
    ok: dict[str, Any] = {
        "source_system": "synthetic",
        "extract_date": "2027-01-08",
        "owner_role": "TP&O",
    }
    return [
        *synthetic_clean(),
        Record(
            "open_role",
            {"role_id": "ROLE-002", "rp": "SAP", "skill_id": "SK-01", "salary": 1},
            **ok,
        ),  # SEC-01
        Record(
            "decision", {"decision_id": "DEC-002"}, committed=True, signed_off=False, **ok
        ),  # SEC-04
        Record(
            "ambition_line",
            {
                "account_id": "ACC-999",
                "rp": "SAP",
                "skill_id": "SK-99",
                "month": "2027-13",
                "demand_fte": -1.0,
            },
            source_system="synthetic",
            extract_date="2026-01-01",
            owner_role="TP&O",
            filename="extract.csv",
        ),  # SEC-05/06
    ]


# Backwards-compatible name from the scaffold.
def synthetic_records() -> list[Record]:
    return synthetic_planted()


def self_check() -> dict:
    today = date(2027, 1, 15)
    clean = review(
        synthetic_clean(),
        today,
        affordability_loaded=True,
        known_account_ids={"ACC-001"},
        known_skill_ids={"SK-01"},
    )
    assert clean == [] and gate(clean) == "PASS", clean
    planted = review(
        synthetic_planted(),
        today,
        affordability_loaded=False,
        known_account_ids={"ACC-001"},
        known_skill_ids={"SK-01"},
    )
    controls = {f.control for f in planted}
    assert {"SEC-01", "SEC-04", "SEC-05", "SEC-06", "SEC-10"} <= controls, controls
    assert gate(planted) == "HOLD"
    # Medium-only findings pass only with explicit accepted-risk sign-off.
    medium = [Finding("SEC-10", "medium", "placeholder", "warn")]
    assert gate(medium) == "HOLD" and gate(medium, {"SEC-10"}) == "PASS"
    assert scan_text_for_secrets("token: vault:betty/atp") == []
    assert scan_text_for_secrets("token=abc12345")[0].control == "SEC-08"
    tampered = synthetic_clean()[0]
    tampered.fields["demand_fte"] = 99.0  # stored hash no longer matches
    assert any(f.control == "SEC-09" for f in review([tampered], today, True))
    return {
        "clean_gate": "PASS",
        "planted_gate": "HOLD",
        "planted_controls": sorted(controls),
        "planted_findings": [asdict(f) for f in planted],
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logger.info("%s", json.dumps(self_check(), indent=2))
