"""Betty Phase 3: talent planning 5B split (implemented, synthetic only).

Pure Python, no external calls, no client/private data, no secrets.
Output is a draft plan for named-owner sign-off; no autonomous headcount,
budget or hire commits (``commit_plan`` refuses unsigned drafts).

5B taxonomy (build/buy/borrow/bot/balance) is NOT settled until the
workshop accepts it: plans carry ``taxonomy_confirmed=False`` by default and
flag that as an exception. Rounding: allocations are rounded to 2dp by the
largest-remainder method so they sum *exactly* to demand FTE.
"""

import logging
import re
from dataclasses import dataclass, field
from enum import Enum

logger = logging.getLogger(__name__)

PILOT_RPS = frozenset({"SAP", "Oracle"})
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class Channel5B(Enum):
    BUILD = "build"
    BUY = "buy"
    BORROW = "borrow"
    BOT = "bot"
    BALANCE = "balance"


@dataclass(frozen=True)
class AmbitionLine:
    ambition_line_id: str
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float

    def __post_init__(self) -> None:
        if self.rp not in PILOT_RPS:
            raise ValueError(f"rp {self.rp!r} outside pilot {sorted(PILOT_RPS)}")
        if not _MONTH_RE.match(self.month or ""):
            raise ValueError(f"invalid month {self.month!r}; expected YYYY-MM")
        if self.demand_fte < 0:
            raise ValueError("demand_fte must be >= 0")


@dataclass(frozen=True)
class AffordableLine:
    rp: str
    month: str
    revenue: float
    revenue_growth_rate: float
    headcount_cap: float
    affordable_fte: float
    is_placeholder: bool = False  # True when revenue extract missing

    def __post_init__(self) -> None:
        if self.rp not in PILOT_RPS:
            raise ValueError(f"rp {self.rp!r} outside pilot {sorted(PILOT_RPS)}")
        if min(self.revenue, self.headcount_cap, self.affordable_fte) < 0:
            raise ValueError("revenue/headcount_cap/affordable_fte must be >= 0")


@dataclass(frozen=True)
class ContractorRule:
    """Versioned rule; enforced only when accepted (Y/N + date + owner)."""

    rule_id: str
    owner: str
    accepted: bool
    date: str
    max_borrow_share: float  # borrow FTE / demand FTE ceiling, 0-1

    def __post_init__(self) -> None:
        if not self.rule_id or not self.owner or not self.date:
            raise ValueError("rule_id, owner and date are required")
        if not 0.0 <= self.max_borrow_share <= 1.0:
            raise ValueError("max_borrow_share must be within 0-1")


@dataclass
class Plan5B:
    ambition_line_id: str
    allocations: dict[Channel5B, float]
    exceptions: list[str] = field(default_factory=list)
    affordability_placeholder: bool = False
    state: str = "draft"
    taxonomy_confirmed: bool = False
    sign_off_owner: str = ""
    sign_off_timestamp: str = ""
    sign_off_rationale: str = ""

    def total(self) -> float:
        return round(sum(self.allocations.values()), 2)


@dataclass
class AtpReconciliation:
    rp: str
    skill_id: str
    month: str
    planned_fte: float
    atp_fte: float
    variance_pct: float
    unmatched: bool


def affordability_cap(affordable: AffordableLine) -> float:
    """Affordable FTE ceiling.

    Rule (to be accepted in the rules sprint): headcount growth capped at
    ~1/3 of revenue growth, i.e. ``headcount_cap * (1 + growth/3)`` is the
    growth ceiling and the affordable line's own ``affordable_fte`` binds
    below it. Placeholder lines still compute, but callers must flag them.
    """
    growth_ceiling = affordable.headcount_cap * (
        1.0 + max(affordable.revenue_growth_rate, 0.0) / 3.0
    )
    return round(min(affordable.affordable_fte, growth_ceiling), 2)


def reskilling_before_buy(line: AmbitionLine, reskillable_fte: float) -> float:
    """FTE that must be reskilled (build) before any buy is proposed."""
    if reskillable_fte < 0:
        raise ValueError("reskillable_fte must be >= 0")
    return round(min(line.demand_fte, reskillable_fte), 2)


def _largest_remainder(raw: dict[Channel5B, float], total: float) -> dict[Channel5B, float]:
    """Round to 2dp so allocations sum exactly to ``total`` (2dp)."""
    cents = {c: int(v * 100) for c, v in raw.items()}  # floor for v >= 0
    remainder = round(total * 100) - sum(cents.values())
    order = sorted(raw, key=lambda c: raw[c] * 100 - cents[c], reverse=True)
    i = 0
    while remainder > 0 and order:
        cents[order[i % len(order)]] += 1
        remainder -= 1
        i += 1
    return {c: cents.get(c, 0) / 100 for c in Channel5B}


def split_5b(
    line: AmbitionLine,
    affordable: AffordableLine,
    weights: dict[Channel5B, float],
    *,
    reskillable_fte: float = 0.0,
    contractor_rules: list[ContractorRule] | None = None,
    taxonomy_confirmed: bool = False,
    owner: str = "RP/Engine lead owner",
) -> Plan5B:
    """Draft 5B split summing exactly to demand FTE.

    Order of checks: reskilling-before-buy first (reskillable FTE is
    reserved to BUILD before any BUY allocation of the remainder), then
    accepted contractor rules cap BORROW share (excess moves to BUILD),
    then affordability cap and placeholder/taxonomy flags as exceptions.
    Over-cap demand is flagged, never silently cut or committed.
    """
    if affordable.rp != line.rp or affordable.month != line.month:
        raise ValueError("affordable line rp/month must match ambition line")
    if any(w < 0 for w in weights.values()) or sum(weights.values()) <= 0:
        raise ValueError("weights must be >= 0 with a positive sum")
    exceptions: list[str] = []
    if not taxonomy_confirmed:
        exceptions.append(f"5B taxonomy unconfirmed at workshop owner={owner}")
    required_reskill = reskilling_before_buy(line, reskillable_fte)
    remainder_fte = round(line.demand_fte - required_reskill, 2)
    weight_sum = sum(weights.values())
    raw = {c: remainder_fte * weights.get(c, 0.0) / weight_sum for c in Channel5B}
    raw[Channel5B.BUILD] += required_reskill
    if required_reskill and weights.get(Channel5B.BUY, 0) > 0:
        exceptions.append(
            f"reskilling-before-buy: {required_reskill} FTE reserved to "
            f"build before buy owner={owner}"
        )
    for rule in contractor_rules or []:
        if not rule.accepted:
            exceptions.append(
                f"contractor rule {rule.rule_id} not accepted; not enforced owner={rule.owner}"
            )
            continue
        borrow_cap = line.demand_fte * rule.max_borrow_share
        if raw[Channel5B.BORROW] > borrow_cap:
            excess = raw[Channel5B.BORROW] - borrow_cap
            raw[Channel5B.BORROW] = borrow_cap
            raw[Channel5B.BUILD] += excess
            exceptions.append(
                f"contractor rule {rule.rule_id} capped borrow at "
                f"{round(borrow_cap, 2)} FTE; excess to build owner={rule.owner}"
            )
    allocations = _largest_remainder(raw, line.demand_fte)
    cap = affordability_cap(affordable)
    if line.demand_fte > cap:
        exceptions.append(
            f"demand {line.demand_fte} FTE exceeds affordability cap "
            f"{cap} FTE owner=TSC/Finance owner"
        )
    if affordable.is_placeholder:
        exceptions.append(
            "affordability ratios are placeholders (revenue extract "
            "missing) owner=TSC/Finance owner"
        )
    plan = Plan5B(
        line.ambition_line_id,
        allocations,
        exceptions,
        affordability_placeholder=affordable.is_placeholder,
        taxonomy_confirmed=taxonomy_confirmed,
    )
    assert plan.total() == round(line.demand_fte, 2)
    return plan


def reconcile_to_atp(plans: list[Plan5B], atp_fte: float) -> float:
    planned = sum(p.total() for p in plans)
    return 0.0 if atp_fte == 0 else round(abs(planned - atp_fte) / atp_fte * 100, 2)


def reconcile_plans_to_atp(
    lines: list[AmbitionLine], plans: list[Plan5B], atp_by_key: dict[tuple[str, str, str], float]
) -> list[AtpReconciliation]:
    """Variance per RP x skill x month; lines with no ATP key are unmatched."""
    by_id = {p.ambition_line_id: p for p in plans}
    grouped: dict[tuple[str, str, str], float] = {}
    for line in lines:
        key = (line.rp, line.skill_id, line.month)
        grouped[key] = grouped.get(key, 0.0) + by_id[line.ambition_line_id].total()
    out = []
    for (rp, skill, month), planned in sorted(grouped.items()):
        atp = atp_by_key.get((rp, skill, month))
        out.append(
            AtpReconciliation(
                rp,
                skill,
                month,
                round(planned, 2),
                round(atp or 0.0, 2),
                reconcile_to_atp([Plan5B("", {Channel5B.BUILD: planned})], atp or 0.0)
                if atp
                else 100.0,
                unmatched=atp is None,
            )
        )
    return out


def sign_off_plan(plan: Plan5B, owner: str, timestamp: str, rationale: str) -> Plan5B:
    if plan.state != "draft":
        raise ValueError(f"plan is {plan.state}, not draft")
    if not owner.strip() or not timestamp.strip() or not rationale.strip():
        raise ValueError("sign-off requires named owner, timestamp and rationale")
    plan.state = "signed_off"
    plan.sign_off_owner, plan.sign_off_timestamp = owner, timestamp
    plan.sign_off_rationale = rationale
    return plan


def commit_plan(plan: Plan5B) -> Plan5B:
    if plan.state != "signed_off" or not plan.sign_off_owner:
        raise ValueError("no autonomous commits: draft plan needs owner sign-off")
    return plan


def synthetic_example() -> Plan5B:
    line = AmbitionLine("AL-SYN-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "2027-02", 10.0)
    affordable = AffordableLine("SAP", "2027-02", 0.0, 0.09, 100.0, 9.0, is_placeholder=True)
    return split_5b(
        line,
        affordable,
        {
            Channel5B.BUILD: 4,
            Channel5B.BUY: 3,
            Channel5B.BORROW: 2,
            Channel5B.BOT: 1,
            Channel5B.BALANCE: 0,
        },
        reskillable_fte=2.0,
        contractor_rules=[
            ContractorRule("CR-SYN-1", "TP&O rule owner", True, "2027-01-15", 0.1),
            ContractorRule("CR-SYN-2", "TP&O rule owner", False, "2027-01-15", 0.0),
        ],
    )


def _self_check() -> None:
    plan = synthetic_example()  # SAP example
    assert plan.total() == 10.0 and plan.state == "draft"
    assert plan.affordability_placeholder is True
    assert plan.allocations[Channel5B.BORROW] == 1.0  # accepted rule cap 10%
    assert plan.allocations[Channel5B.BUILD] >= 2.0  # reskill reserved first
    assert any("reskilling-before-buy" in e for e in plan.exceptions)
    assert any("exceeds affordability cap" in e for e in plan.exceptions)
    assert any("not accepted" in e for e in plan.exceptions)
    # Oracle example + awkward rounding still sums exactly.
    oracle = AmbitionLine("AL-SYN-2", "ACCT-SYN-2", "Oracle", "SK-SYN-2", "2027-02", 7.77)
    affordable = AffordableLine("Oracle", "2027-02", 1000000.0, 0.06, 50.0, 20.0)
    plan2 = split_5b(
        oracle,
        affordable,
        {
            Channel5B.BUILD: 1,
            Channel5B.BUY: 1,
            Channel5B.BORROW: 1,
            Channel5B.BOT: 1,
            Channel5B.BALANCE: 1,
        },
        taxonomy_confirmed=True,
    )
    assert plan2.total() == 7.77
    assert affordability_cap(affordable) == 20.0
    recs = reconcile_plans_to_atp(
        [AmbitionLine("AL-SYN-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "2027-02", 10.0), oracle],
        [plan, plan2],
        {("SAP", "SK-SYN-1", "2027-02"): 9.0},
    )
    by_rp = {r.rp: r for r in recs}
    assert by_rp["SAP"].variance_pct == 11.11 and by_rp["Oracle"].unmatched is True
    try:
        commit_plan(plan)
        raise AssertionError("draft committed")
    except ValueError:
        pass
    sign_off_plan(plan, "rp-owner-syn", "2027-01-16T00:00:00Z", "synthetic rationale")
    assert commit_plan(plan).state == "signed_off"
    logger.info("talent-planning-5b self-check OK")
    logger.info("%s", plan)
    logger.info("%s %s", plan2, recs)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    _self_check()
