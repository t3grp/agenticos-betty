"""Betty Phase 3 scaffold: orchestrator.

Pure Python, synthetic examples only, no external calls, no client data.
Agents draft; named owners sign off. No autonomous commits.
Spec: ../specs/phase3-orchestrator.md
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class CommitmentState(Enum):
    DRAFT = "draft"
    SIGNED_OFF = "signed_off"
    REJECTED = "rejected"


@dataclass(frozen=True)
class Rule:
    rule_id: str
    description: str
    input_fields: tuple[str, ...]
    logic: str
    example_sap_line: str
    example_oracle_line: str
    owner: str
    accepted: bool
    date: str


@dataclass
class DecisionLogEntry:
    decision_id: str
    spine_ref: str
    owner: str
    state: CommitmentState = CommitmentState.DRAFT
    sign_off: str = ""
    timestamp: str = ""
    rationale: str = ""


@dataclass
class Reconciliation:
    name: str  # revenue->ATP | ambition->RP | skill demand->RP
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[str] = field(default_factory=list)


@dataclass
class Brief:
    rp: str
    month: str
    reconciliations: list[Reconciliation]
    decisions: list[DecisionLogEntry]
    affordability_placeholder: bool  # True if revenue extract missing
    provenance_note: str  # source system + extract date + owner per figure


def sign_off(entry: DecisionLogEntry, owner: str, timestamp: str,
             rationale: str) -> DecisionLogEntry:
    """Only a named owner can move draft -> signed_off."""
    if not owner or not rationale:
        raise ValueError("sign-off requires named owner and rationale")
    entry.state, entry.sign_off = CommitmentState.SIGNED_OFF, owner
    entry.timestamp, entry.rationale = timestamp, rationale
    return entry


def run_reconciliations(spine: dict[str, float]) -> list[Reconciliation]:
    raise NotImplementedError("TODO: three reconciliations over spine totals")


def orchestrate(rp: str, month: str, rules: list[Rule],
                spine: dict[str, float]) -> Brief:
    """Sequence agents, assemble draft brief, route exceptions. Stub."""
    active = [r for r in rules if r.accepted]  # rejected rules never run
    raise NotImplementedError(f"TODO: run {len(active)} accepted rules, draft only")


def synthetic_example() -> Brief:
    rec = Reconciliation("ambition->RP", 90.0, 10.0, 10.0,
                         ["AL-SYN-2 unmatched owner=AO Futurist/TP&O"])
    dec = DecisionLogEntry("DEC-SYN-1", "AL-SYN-1", owner="rp-owner-syn")
    return Brief("SAP", "2027-02", [rec], [dec], True,
                 "synthetic extract 2027-01-08 owner=synthetic")


if __name__ == "__main__":
    print(synthetic_example())
