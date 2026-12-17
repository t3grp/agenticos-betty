"""Betty Phase 3 security-review scaffold. Synthetic data only, stdlib only.

Checks SEC-01..SEC-06/SEC-10 from specs/phase3-security-review.md over
in-memory synthetic spine records and emits findings as JSON.
No network, no secrets, no real person/client data.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import date

FORBIDDEN_FIELDS = {"payroll", "compensation", "salary", "person_name", "email"}
VALID_RPS = {"SAP", "Oracle"}


@dataclass
class Finding:
    control: str
    severity: str  # critical | high | medium | low
    detail: str


@dataclass
class Record:
    entity: str
    fields: dict
    source_system: str = ""
    extract_date: str = ""  # YYYY-MM-DD
    owner_role: str = ""
    signed_off: bool = False
    committed: bool = False

    def row_hash(self) -> str:
        payload = json.dumps(self.fields, sort_keys=True).encode()
        return hashlib.sha256(payload).hexdigest()


def review(records: list[Record], today: date, affordability_loaded: bool) -> list[Finding]:
    findings: list[Finding] = []
    for r in records:
        bad = FORBIDDEN_FIELDS & set(r.fields)
        if bad:  # SEC-01/02
            findings.append(Finding("SEC-01", "critical", f"{r.entity}: forbidden fields {sorted(bad)}"))
        if not (r.source_system and r.extract_date and r.owner_role):  # SEC-03
            findings.append(Finding("SEC-03", "high", f"{r.entity}: missing provenance"))
        if r.committed and not r.signed_off:  # SEC-04
            findings.append(Finding("SEC-04", "critical", f"{r.entity}: committed without sign-off"))
        rp = r.fields.get("rp")
        if rp is not None and rp not in VALID_RPS:  # SEC-06
            findings.append(Finding("SEC-06", "high", f"{r.entity}: invalid rp {rp!r}"))
        for key in ("atp_fte", "demand_fte", "ap27_revenue"):
            if isinstance(r.fields.get(key), (int, float)) and r.fields[key] < 0:
                findings.append(Finding("SEC-06", "medium", f"{r.entity}: negative {key}"))
        if r.extract_date:  # SEC-06 staleness, monthly cycle
            age = (today - date.fromisoformat(r.extract_date)).days
            if age > 35:
                findings.append(Finding("SEC-06", "medium", f"{r.entity}: extract {age}d stale"))
    if not affordability_loaded:  # SEC-10
        findings.append(Finding("SEC-10", "medium", "affordability placeholder must flag in briefs"))
    return findings


def gate(findings: list[Finding]) -> str:
    return "HOLD" if any(f.severity in {"critical", "high"} for f in findings) else "PASS"


def synthetic_records() -> list[Record]:
    ok = dict(source_system="synthetic", extract_date="2027-01-08", owner_role="TP&O")
    return [
        Record("ambition_line", {"account_id": "ACC-001", "rp": "SAP", "skill_id": "SK-01",
                                 "month": "2027-02", "demand_fte": 4.0}, **ok),
        Record("booked_reinventor", {"role_id": "ROLE-001", "person_ref": "PSEUDO-001"}, **ok),
        # Planted violations:
        Record("open_role", {"role_id": "ROLE-002", "rp": "SAP", "salary": 1}, **ok),
        Record("decision", {"decision_id": "DEC-001"}, committed=True, signed_off=False, **ok),
    ]


if __name__ == "__main__":
    findings = review(synthetic_records(), today=date(2027, 1, 15), affordability_loaded=False)
    print(json.dumps({"gate": gate(findings),
                      "findings": [f.__dict__ for f in findings]}, indent=2))
