"""Betty Phase 3 scaffold: workshop join-key decision.

Pure Python, synthetic examples only, no external calls, no client data.
Spec: ../specs/phase3-workshop-join-key.md
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class JoinKeyOption(Enum):
    A_COMPOSITE = "A"   # rp+skill_id+month+account_id (recommended MVP)
    B_SURROGATE = "B"   # spine_line_id + source cross-reference
    C_CANONICAL = "C"   # client canonical IDs only, if proven aligned


@dataclass(frozen=True)
class AmbitionLine:
    ambition_line_id: str
    account_id: str
    rp: str            # pilot: "SAP" | "Oracle"
    skill_id: str
    month: str         # "YYYY-MM"; calendar vs fiscal TBD at workshop
    demand_fte: float
    spine_line_id: str = ""  # Option B surrogate, stored from day one


@dataclass(frozen=True)
class AtpLine:
    atp_line_id: str
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official_submission_flag: bool


@dataclass(frozen=True)
class OpenRole:
    role_id: str
    account_id: str
    rp: str
    skill_id: str
    level: str
    location: str
    channel: str
    ageing_days: int


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[str] = field(default_factory=list)  # each with owner


@dataclass(frozen=True)
class JoinKeyDecision:
    option: JoinKeyOption
    account_mapping_owner: str
    skill_mapping_owner: str
    month_grain: str  # "calendar" | "fiscal"
    rationale: str
    sign_off_owner: str


def ambition_key(line: AmbitionLine) -> tuple[str, str, str, str]:
    """Option A composite key."""
    return (line.rp, line.skill_id, line.month, line.account_id)


def atp_key(line: AtpLine) -> tuple[str, str, str]:
    return (line.rp, line.skill_id, line.month)


def role_key(role: OpenRole) -> tuple[str, str, str]:
    return (role.account_id, role.rp, role.skill_id)


def canonicalise(value: str, mapping: dict[str, str]) -> str | None:
    """Map a source account/skill variant to canonical form; None = exception."""
    raise NotImplementedError("TODO: versioned mapping tables owned by AO Futurist/TP&O")


def assign_spine_line_id(line: AmbitionLine) -> AmbitionLine:
    """Option B surrogate assignment (deterministic on Option A key first)."""
    raise NotImplementedError("TODO: deterministic match, manual exception queue")


def reconcile(name: str, left_total: float, right_total: float,
              exceptions: list[str]) -> Reconciliation:
    variance = 0.0 if left_total == 0 else abs(left_total - right_total) / left_total * 100
    return Reconciliation(name, min(left_total, right_total),
                          abs(left_total - right_total), round(variance, 2), exceptions)


def synthetic_example() -> tuple[list[AmbitionLine], list[AtpLine], list[OpenRole]]:
    ambition = [AmbitionLine("AL-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "2027-02", 10.0),
                AmbitionLine("AL-2", "ACCT-SYN-2", "Oracle", "SK-SYN-2", "2027-02", 5.0)]
    atp = [AtpLine("ATP-1", "SAP", "SK-SYN-1", "2027-02", 9.0, True)]
    roles = [OpenRole("ROLE-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "L3", "SG", "buy", 30)]
    return ambition, atp, roles  # AL-2 intentionally unmatched (planted mismatch)


if __name__ == "__main__":
    a, t, r = synthetic_example()
    print(ambition_key(a[0]), atp_key(t[0]), role_key(r[0]))
