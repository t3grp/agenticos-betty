"""Betty Phase 3 scaffold: talent planning 5B split.

Pure Python, synthetic examples only, no external calls, no client data.
5B taxonomy to be confirmed at workshop. Draft only; owner sign-off required.
Spec: ../specs/phase3-talent-planning-5b.md
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class Channel5B(Enum):
    # TODO: confirm taxonomy with AO Futurist/TP&O at workshop before hard-coding.
    BUILD = "build"
    BUY = "buy"
    BORROW = "borrow"
    BOT = "bot"
    BALANCE = "balance"


@dataclass(frozen=True)
class AmbitionLine:
    ambition_line_id: str
    account_id: str
    rp: str  # pilot: "SAP" | "Oracle"
    skill_id: str
    month: str
    demand_fte: float


@dataclass(frozen=True)
class AffordableLine:
    rp: str
    month: str
    revenue: float
    revenue_growth_rate: float
    headcount_cap: float
    affordable_fte: float
    is_placeholder: bool = False  # True when revenue extract missing


@dataclass
class Plan5B:
    ambition_line_id: str
    allocations: dict[Channel5B, float]
    exceptions: list[str] = field(default_factory=list)
    affordability_placeholder: bool = False
    state: str = "draft"  # draft only until named owner signs off

    def total(self) -> float:
        return sum(self.allocations.values())


def affordability_cap(affordable: AffordableLine) -> float:
    """Cap ~1/3 of revenue growth (rule to be accepted in rules sprint)."""
    raise NotImplementedError("TODO: apply accepted affordability rule")


def reskilling_before_buy(line: AmbitionLine, reskillable_fte: float) -> float:
    """FTE that must be reskilled before any buy allocation. Stub."""
    raise NotImplementedError("TODO: reskilling-before-buy check")


def split_5b(line: AmbitionLine, affordable: AffordableLine,
             weights: dict[Channel5B, float]) -> Plan5B:
    """Allocations must sum exactly to demand_fte. Stub."""
    raise NotImplementedError("TODO: 5B split + contractor rules + rounding rule")


def reconcile_to_atp(plans: list[Plan5B], atp_fte: float) -> float:
    """Return variance % of planned total vs ATP FTE for RP x skill x month."""
    planned = sum(p.total() for p in plans)
    return 0.0 if atp_fte == 0 else round(abs(planned - atp_fte) / atp_fte * 100, 2)


def synthetic_example() -> Plan5B:
    return Plan5B("AL-SYN-1",
                  {Channel5B.BUILD: 4.0, Channel5B.BUY: 3.0,
                   Channel5B.BORROW: 2.0, Channel5B.BOT: 1.0,
                   Channel5B.BALANCE: 0.0},
                  affordability_placeholder=True)


if __name__ == "__main__":
    plan = synthetic_example()
    assert plan.total() == 10.0
    print(plan, "variance_vs_atp_9:", reconcile_to_atp([plan], 9.0))
