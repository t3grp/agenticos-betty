"""Betty Phase 3 — Rules sprint scaffold (synthetic only).

Pure-Python typed stubs. Rule owners by role only; named individuals live
in the decision log outside the public repo. Unaccepted rules never run
as production logic (shadow-labelled at most).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from enum import Enum


class RuleStatus(Enum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"
    DEFERRED = "deferred"


PRIORITY_RULES = (
    "ambition-atp-convergence",
    "five-b-split",
    "affordability-cap",
    "reskilling-before-buy",
    "contractor-rules",
)


@dataclass(frozen=True)
class Rule:
    rule_id: str
    description: str
    input_fields: tuple[str, ...]
    logic: str  # deterministic, human-readable; parameters versioned below
    example_pilot_a: str  # synthetic worked example, pilot RP-A
    example_pilot_b: str  # synthetic worked example, pilot RP-B
    owner_role: str
    status: RuleStatus = RuleStatus.PENDING
    decided_on: date | None = None
    version: str = "synthetic-v0"

    @property
    def accepted(self) -> bool:  # template field: accepted Y/N
        return self.status is RuleStatus.ACCEPTED


@dataclass
class RuleRegister:
    rules: list[Rule] = field(default_factory=list)
    version: str = "synthetic-v0"

    def add(self, rule: Rule) -> None:
        if any(r.rule_id == rule.rule_id for r in self.rules):
            raise ValueError(f"duplicate rule_id {rule.rule_id}; bump version instead")
        self.rules.append(rule)

    def production_rules(self) -> list[Rule]:
        return [r for r in self.rules if r.accepted]

    def gate_gaps(self) -> list[str]:
        """Priority rules neither accepted nor explicitly deferred."""
        by_id = {r.rule_id: r for r in self.rules}
        return [rid for rid in PRIORITY_RULES
                if rid not in by_id
                or by_id[rid].status not in (RuleStatus.ACCEPTED, RuleStatus.DEFERRED)]

    def conflicts(self) -> list[tuple[str, str]]:
        """Same input fields + different logic => escalate, don't resolve by order."""
        out: list[tuple[str, str]] = []
        for i, a in enumerate(self.rules):
            for b in self.rules[i + 1:]:
                if a.input_fields == b.input_fields and a.logic != b.logic:
                    out.append((a.rule_id, b.rule_id))
        return out


def validate_rule(rule: Rule, spine_fields: set[str]) -> list[str]:
    problems: list[str] = []
    missing = [f for f in rule.input_fields if f not in spine_fields]
    if missing:
        problems.append(f"input fields not in spine/extract spec: {missing}")
    if not rule.example_pilot_a or not rule.example_pilot_b:
        problems.append("needs synthetic worked example per pilot RP")
    if rule.status in (RuleStatus.ACCEPTED, RuleStatus.REJECTED) and rule.decided_on is None:
        problems.append("accepted/rejected rule needs decision date")
    return problems


if __name__ == "__main__":
    reg = RuleRegister()
    reg.add(Rule(
        "affordability-cap", "Headcount growth capped at ~1/3 revenue growth",
        ("rp", "month", "revenue_growth_rate", "headcount_baseline"),
        "cap = baseline * (1 + (1/3) * revenue_growth_rate)",
        "RP-A synthetic: baseline 300, growth 9% -> cap 309",
        "RP-B synthetic: baseline 200, growth 6% -> cap 204",
        owner_role="TSC Lead + Finance",
        status=RuleStatus.PENDING,
    ))
    spine = {"rp", "month", "revenue_growth_rate", "headcount_baseline"}
    print("problems:", validate_rule(reg.rules[0], spine))
    print("production rules:", [r.rule_id for r in reg.production_rules()])
    print("gate gaps:", reg.gate_gaps())
