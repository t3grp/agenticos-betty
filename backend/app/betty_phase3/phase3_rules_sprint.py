"""Betty Phase 3 — Rules sprint register (synthetic only).

Versioned, testable rule register. Owners by role only; named individuals
live in the decision log outside the public repo. Unaccepted rules never
run as production logic (shadow-labelled at most). Agents draft rule
formulations; named owners accept/reject. No autonomous commits.
"""

import logging
from dataclasses import dataclass, field
from datetime import date
from enum import Enum

logger = logging.getLogger(__name__)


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
# Spine/extract fields rules may reference (synthetic spec field set).
SPINE_FIELDS = frozenset(
    {
        "rp",
        "skill_id",
        "month",
        "account_id",
        "demand_fte",
        "ambition_fte",
        "atp_fte",
        "revenue",
        "revenue_growth_rate",
        "headcount_baseline",
        "affordable_fte",
        "open_roles",
        "reskill_candidates",
        "contractor_fte",
        "five_b_category",
        "extract_date",
    }
)


@dataclass(frozen=True)
class Rule:
    rule_id: str
    description: str
    input_fields: tuple[str, ...]
    logic: str
    example_pilot_a: str  # synthetic, pilot RP-A
    example_pilot_b: str  # synthetic, pilot RP-B
    owner_role: str
    status: RuleStatus = RuleStatus.PENDING
    decided_on: date | None = None
    version: str = "synthetic-v0"
    deputy_role: str = ""  # reviewer/deputy so one approver is not a bottleneck
    review_sla_days: int | None = None

    @property
    def accepted(self) -> bool:
        return self.status is RuleStatus.ACCEPTED

    def cite(self) -> str:
        return f"{self.rule_id}@{self.version} [{self.status.value}]"


@dataclass(frozen=True)
class RuleTestCase:
    rule_id: str
    name: str
    inputs: dict
    expected_pass: bool


@dataclass
class RuleRegister:
    rules: list[Rule] = field(default_factory=list)
    version: str = "synthetic-v0"
    open_questions: list[tuple[str, str, date]] = field(default_factory=list)  # q, owner, due

    def add(self, rule: Rule) -> None:
        if any(r.rule_id == rule.rule_id and r.version == rule.version for r in self.rules):
            raise ValueError(
                f"duplicate {rule.rule_id}@{rule.version}; bump version, never silently edit"
            )
        self.rules.append(rule)

    def production_rules(self) -> list[Rule]:
        return [r for r in self.rules if r.accepted]

    def shadow_rules(self) -> list[Rule]:
        """Pending rules: labelled shadow only, excluded from production logic."""
        return [r for r in self.rules if r.status is RuleStatus.PENDING]

    def gate_gaps(self) -> list[str]:
        by_id = {r.rule_id: r for r in self.rules}
        return [
            rid
            for rid in PRIORITY_RULES
            if rid not in by_id
            or by_id[rid].status not in (RuleStatus.ACCEPTED, RuleStatus.DEFERRED)
        ]

    def conflicts(self) -> list[tuple[str, str]]:
        """Same inputs, different logic => escalate; never resolve by code order."""
        out = []
        for i, a in enumerate(self.rules):
            for b in self.rules[i + 1 :]:
                if (
                    set(a.input_fields) == set(b.input_fields)
                    and a.logic.strip().lower() != b.logic.strip().lower()
                    and RuleStatus.REJECTED not in (a.status, b.status)
                ):
                    out.append((a.rule_id, b.rule_id))
        return out

    def brief_citation(self) -> str:
        cited = ", ".join(r.cite() for r in self.production_rules()) or "none accepted"
        return f"rule-register={self.version}; production rules: {cited}"


def validate_rule(rule: Rule, spine_fields: set[str] | frozenset = SPINE_FIELDS) -> list[str]:
    problems = []
    if not rule.rule_id.strip() or not rule.description.strip() or not rule.owner_role.strip():
        problems.append("rule_id, description and owner_role required")
    missing = [f for f in rule.input_fields if f not in spine_fields]
    if missing:
        problems.append(f"input fields not in spine/extract spec: {missing}")
    if not rule.example_pilot_a or not rule.example_pilot_b:
        problems.append("needs synthetic worked example per pilot RP")
    if (
        rule.status in (RuleStatus.ACCEPTED, RuleStatus.REJECTED, RuleStatus.DEFERRED)
        and rule.decided_on is None
    ):
        problems.append("decided/deferred rule needs decision date")
    if rule.accepted and (not rule.deputy_role or rule.review_sla_days is None):
        problems.append("accepted rule needs deputy/reviewer role + review SLA")
    return problems


# --- Deterministic predicates for priority rules (parameters, not magic) ---
@dataclass(frozen=True)
class RuleParams:
    cap_ratio: float = 1.0 / 3.0
    convergence_tolerance_pct: float = 5.0
    contractor_max_share: float = 0.20
    version: str = "synthetic-v0"


def evaluate(rule_id: str, inputs: dict, params: RuleParams = RuleParams()) -> bool:
    """Pass/fail for a rule on synthetic inputs. Unknown rule => error."""
    if rule_id == "affordability-cap":
        cap = inputs["headcount_baseline"] * (1 + params.cap_ratio * inputs["revenue_growth_rate"])
        return inputs["demand_fte"] <= cap + 1e-9
    if rule_id == "ambition-atp-convergence":
        base = inputs["ambition_fte"]
        return (
            base > 0
            and abs(inputs["atp_fte"] - base) / base * 100 <= params.convergence_tolerance_pct
        )
    if rule_id == "reskilling-before-buy":
        return inputs["open_roles"] <= 0 or inputs["reskill_candidates"] > 0
    if rule_id == "contractor-rules":
        total = inputs["demand_fte"]
        return total > 0 and inputs["contractor_fte"] / total <= params.contractor_max_share + 1e-9
    if rule_id == "five-b-split":
        return (
            inputs.get("five_b_category") in {"build", "buy", "borrow", "bind", "bot"}
            and inputs["demand_fte"] >= 0
        )
    raise ValueError(f"no predicate for rule {rule_id!r}")


def synthetic_register() -> RuleRegister:
    """All priority rules drafted (pending) with synthetic examples.
    None is accepted here: acceptance is a workshop owner decision."""
    reg = RuleRegister()
    reg.add(
        Rule(
            "ambition-atp-convergence",
            "ATP within tolerance of ambition",
            ("rp", "month", "ambition_fte", "atp_fte"),
            "|atp-ambition|/ambition <= 5%",
            "RP-A synthetic: ambition 100, ATP 97 -> pass",
            "RP-B synthetic: ambition 80, ATP 70 -> fail/escalate",
            owner_role="RP owner",
        )
    )
    reg.add(
        Rule(
            "five-b-split",
            "Demand classified into a 5B category",
            ("rp", "skill_id", "month", "five_b_category", "demand_fte"),
            "category in {build,buy,borrow,bind,bot} and demand>=0",
            "RP-A synthetic: build 20 FTE -> pass",
            "RP-B synthetic: unclassified 5 FTE -> fail",
            owner_role="Engine lead",
        )
    )
    reg.add(
        Rule(
            "affordability-cap",
            "Headcount growth capped at ~1/3 revenue growth",
            ("rp", "month", "revenue_growth_rate", "headcount_baseline", "demand_fte"),
            "demand <= baseline * (1 + (1/3) * revenue_growth_rate)",
            "RP-A synthetic: baseline 300, growth 9%, demand 309 -> pass",
            "RP-B synthetic: baseline 200, growth 6%, demand 210 -> fail (cap 204)",
            owner_role="TSC Lead + Finance",
        )
    )
    reg.add(
        Rule(
            "reskilling-before-buy",
            "Reskill candidates checked before buy",
            ("rp", "skill_id", "month", "open_roles", "reskill_candidates"),
            "open_roles>0 requires reskill_candidates>0 checked first",
            "RP-A synthetic: 4 open, 2 candidates -> pass",
            "RP-B synthetic: 3 open, 0 candidates -> fail/escalate",
            owner_role="TP&O",
        )
    )
    reg.add(
        Rule(
            "contractor-rules",
            "Contractor share within cap",
            ("rp", "month", "contractor_fte", "demand_fte"),
            "contractor_fte/demand_fte <= 20%",
            "RP-A synthetic: 10/100 -> pass",
            "RP-B synthetic: 30/100 -> fail",
            owner_role="RP owner",
        )
    )
    reg.open_questions.append(
        (
            "Confirm cap ratio, rounding, negative-growth handling",
            "TSC Lead + Finance",
            date(2027, 1, 22),
        )
    )
    return reg


SYNTHETIC_TESTS = (
    RuleTestCase(
        "affordability-cap",
        "at cap",
        {"headcount_baseline": 300.0, "revenue_growth_rate": 0.09, "demand_fte": 309.0},
        True,
    ),
    RuleTestCase(
        "affordability-cap",
        "over cap",
        {"headcount_baseline": 200.0, "revenue_growth_rate": 0.06, "demand_fte": 210.0},
        False,
    ),
    RuleTestCase(
        "ambition-atp-convergence", "within", {"ambition_fte": 100.0, "atp_fte": 97.0}, True
    ),
    RuleTestCase(
        "ambition-atp-convergence", "outside", {"ambition_fte": 80.0, "atp_fte": 70.0}, False
    ),
    RuleTestCase(
        "reskilling-before-buy", "candidates", {"open_roles": 4, "reskill_candidates": 2}, True
    ),
    RuleTestCase(
        "reskilling-before-buy", "none", {"open_roles": 3, "reskill_candidates": 0}, False
    ),
    RuleTestCase("contractor-rules", "within", {"contractor_fte": 10.0, "demand_fte": 100.0}, True),
    RuleTestCase("contractor-rules", "over", {"contractor_fte": 30.0, "demand_fte": 100.0}, False),
    RuleTestCase(
        "five-b-split", "classified", {"five_b_category": "build", "demand_fte": 20.0}, True
    ),
    RuleTestCase("five-b-split", "unclassified", {"five_b_category": "", "demand_fte": 5.0}, False),
)


def run_tests(cases=SYNTHETIC_TESTS) -> list[tuple[RuleTestCase, bool]]:
    return [(c, evaluate(c.rule_id, c.inputs) == c.expected_pass) for c in cases]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    reg = synthetic_register()
    for rule in reg.rules:
        assert validate_rule(rule) == [], (rule.rule_id, validate_rule(rule))
    assert reg.production_rules() == []  # pending never runs as production
    assert len(reg.shadow_rules()) == len(PRIORITY_RULES)
    assert reg.gate_gaps() == list(PRIORITY_RULES)  # stated plainly pre-workshop
    assert reg.conflicts() == []
    results = run_tests()
    assert all(ok for _, ok in results), results
    # Each priority rule has >=1 passing and >=1 failing synthetic case.
    for rid in PRIORITY_RULES:
        cases = [c for c in SYNTHETIC_TESTS if c.rule_id == rid]
        assert any(c.expected_pass for c in cases) and any(not c.expected_pass for c in cases)
    # Conflict detection: same inputs, different logic.
    clash = RuleRegister(
        rules=[
            reg.rules[2],
            Rule(
                "affordability-cap-alt",
                "Different cap",
                reg.rules[2].input_fields,
                "demand <= baseline",
                "RP-A synthetic x",
                "RP-B synthetic y",
                owner_role="TSC Lead + Finance",
            ),
        ]
    )
    assert clash.conflicts() == [("affordability-cap", "affordability-cap-alt")]
    logger.info("%s", reg.brief_citation())
    logger.info("gate gaps (pending workshop acceptance): %s", reg.gate_gaps())
    logger.info("synthetic tests: %s/%s passed", sum(ok for _, ok in results), len(results))
    logger.info("ALL CHECKS PASSED")
