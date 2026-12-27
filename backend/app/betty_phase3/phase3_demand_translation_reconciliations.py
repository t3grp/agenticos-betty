"""Betty Phase 3 - demand translation & reconciliations. Synthetic only.

Option A composite join (rp+skill_id+month[+account_id]) with Option B
surrogate spine_line_id stored from day one. Three reconciliations, each
emitting matched/unmatched totals, variance %, and exceptions with owners
and suggested actions. Unmatched lines are never dropped or force-matched.
Agents draft; named owners sign off breaches in the decision log.
Standard library only; deterministic output ordering.
"""

import hashlib
import itertools
import logging
import re
from collections import defaultdict
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

TOLERANCE_PCT = 1.0
PILOT_RPS = {"rp_sap", "rp_oracle"}
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
AFFORDABILITY_RATIO = 1 / 3  # placeholder until Finance-owned extract lands
RULE_SET_VERSION = "rules-v0.1"
_counter = itertools.count(1)


def _validate(rp: str, month: str, amount: float, label: str) -> None:
    if rp not in PILOT_RPS:
        raise ValueError(f"{label}: rp outside pilot set: {rp!r}")
    if not MONTH_RE.match(month or ""):
        raise ValueError(f"{label}: invalid month: {month!r}")
    if isinstance(amount, bool) or not isinstance(amount, (int, float)) or amount < 0:
        raise ValueError(f"{label}: amount must be a non-negative number: {amount!r}")


def row_hash(values: tuple) -> str:
    return hashlib.sha256(repr(values).encode()).hexdigest()[:16]


@dataclass
class AmbitionLine:
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    owner: str = "cg_lead_role"
    source_file: str = "betty_ap27_20270108.csv"
    extract_date: str = "2027-01-08"
    spine_line_id: str = field(default_factory=lambda: f"spine_{next(_counter):04d}")

    def __post_init__(self) -> None:
        _validate(self.rp, self.month, self.demand_fte, "ambition")
        if not self.account_id or not self.skill_id:
            raise ValueError("ambition: account_id and skill_id are required")

    @property
    def join_key(self) -> tuple:
        return (self.rp, self.skill_id, self.month)

    @property
    def ambition_key(self) -> tuple:
        return (self.rp, self.skill_id, self.month, self.account_id)

    @property
    def provenance(self) -> dict:
        return {
            "source_file": self.source_file,
            "extract_date": self.extract_date,
            "owner": self.owner,
            "spine_line_id": self.spine_line_id,
            "row_hash": row_hash((*self.ambition_key, self.demand_fte)),
        }


@dataclass
class AtpLine:
    atp_line_id: str
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official_submission_flag: bool = True
    owner: str = "rp_lead_role"
    source_file: str = "betty_atp_20270108.csv"
    extract_date: str = "2027-01-08"
    spine_line_id: str = field(default_factory=lambda: f"spine_{next(_counter):04d}")

    def __post_init__(self) -> None:
        _validate(self.rp, self.month, self.atp_fte, "atp")

    @property
    def join_key(self) -> tuple:
        return (self.rp, self.skill_id, self.month)


@dataclass
class AffordableLine:
    rp: str
    month: str
    revenue: float
    revenue_growth_rate: float
    headcount_baseline: float
    owner: str = "finance_role"
    ratio: float = AFFORDABILITY_RATIO
    is_placeholder: bool = True

    def __post_init__(self) -> None:
        _validate(self.rp, self.month, self.revenue, "affordable")
        if self.headcount_baseline < 0 or not (0 < self.ratio <= 1):
            raise ValueError("affordable: baseline >= 0 and 0 < ratio <= 1 required")

    @property
    def affordable_fte(self) -> float:
        # Placeholder cap ~1/3 of revenue growth; flag until real extract lands.
        return self.headcount_baseline * (1 + self.revenue_growth_rate * self.ratio)


@dataclass(frozen=True)
class TranslationRule:
    rule_id: str
    description: str
    input_fields: tuple
    logic: str
    example_sap: str
    example_oracle: str
    owner: str
    accepted: bool
    date: str
    version: str = RULE_SET_VERSION


RULES = [
    TranslationRule(
        "rule_convergence",
        "Ambition converges to ATP per rp/skill/month",
        ("demand_fte", "atp_fte"),
        "variance within tolerance or exception",
        "rp_sap skill_sap_abap 12 vs 10 -> exception",
        "rp_oracle skill_oracle_fusion 8 vs 8 -> matched",
        "planning_lead_role",
        True,
        "2027-01-08",
    ),
    TranslationRule(
        "rule_affordability_cap",
        "Affordable FTE caps ATP submission",
        ("revenue_growth_rate", "headcount_baseline"),
        "baseline * (1 + growth/3), placeholder-flagged",
        "rp_sap baseline 10 growth 9% -> 10.3",
        "rp_oracle baseline 8 growth 6% -> 8.16",
        "finance_role",
        False,
        "2027-01-08",
    ),
    TranslationRule(
        "rule_reskill_before_buy",
        "Reskilling checked before external hire",
        ("skill_id", "bench"),
        "adjacent bench + ramp fits window first",
        "skill_java bench -> skill_sap_abap",
        "skill_sql bench -> skill_oracle_fusion",
        "engine_lead_role",
        True,
        "2027-01-08",
    ),
]


def canonicalise(value: str, mapping: dict[str, str]) -> str | None:
    """Map a variant to its canonical id; None means unmatched (exception queue)."""
    return mapping.get(value, value if value in set(mapping.values()) else None)


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[dict]
    tolerance_pct: float = TOLERANCE_PCT
    placeholder: bool = False

    def within_tolerance(self) -> bool:
        return abs(self.variance_pct) <= self.tolerance_pct and not self.exceptions

    def summary(self) -> dict:
        return {
            "name": self.name,
            "matched_total": round(self.matched_total, 4),
            "unmatched_total": round(self.unmatched_total, 4),
            "variance_pct": round(self.variance_pct, 2),
            "exception_count": len(self.exceptions),
            "within_tolerance": self.within_tolerance(),
            "placeholder": self.placeholder,
            "rule_set_version": RULE_SET_VERSION,
        }


def _suggested_action(delta: float) -> str:
    if delta > 0:
        return "owner to confirm demand or raise ATP line"
    return "owner to confirm ATP line or retire excess"


def _reconcile(
    name: str,
    left: dict,
    right: dict,
    owners: dict,
    tolerance_pct: float = TOLERANCE_PCT,
    placeholder: bool = False,
) -> Reconciliation:
    keys = sorted(set(left) | set(right), key=repr)
    matched = sum(min(left.get(k, 0.0), right.get(k, 0.0)) for k in keys)
    unmatched = sum(abs(left.get(k, 0.0) - right.get(k, 0.0)) for k in keys)
    total_right = sum(right.values())
    variance = 100.0 * (sum(left.values()) - total_right) / max(abs(total_right), 1e-9)
    exceptions = [
        {
            "key": k,
            "left": left.get(k, 0.0),
            "right": right.get(k, 0.0),
            "delta": left.get(k, 0.0) - right.get(k, 0.0),
            "owner": owners.get(k, "planning_lead_role"),
            "suggested_action": _suggested_action(left.get(k, 0.0) - right.get(k, 0.0)),
        }
        for k in keys
        if abs(left.get(k, 0.0) - right.get(k, 0.0)) > 1e-9
    ]
    return Reconciliation(
        name, matched, unmatched, variance, exceptions, tolerance_pct, placeholder
    )


def run_all(
    ambition: list[AmbitionLine],
    atp: list[AtpLine],
    affordable: list[AffordableLine],
    skill_demand: dict[tuple, float],
    tolerance_pct: float = TOLERANCE_PCT,
) -> list[Reconciliation]:
    for key, value in skill_demand.items():
        if len(key) != 3:
            raise ValueError(f"skill_demand key must be (rp, skill_id, month): {key!r}")
        _validate(key[0], key[2], value, "skill_demand")
    amb: dict[tuple, float] = defaultdict(float)
    owners: dict[tuple, str] = {}
    for line in ambition:
        amb[line.join_key] += line.demand_fte
        owners[line.join_key] = line.owner
    atp_by_key: dict[tuple, float] = defaultdict(float)
    atp_by_rp_month: dict[tuple, float] = defaultdict(float)
    for line in atp:  # only the official submission counts as committed
        if line.official_submission_flag:
            atp_by_key[line.join_key] += line.atp_fte
            atp_by_rp_month[(line.rp, line.month)] += line.atp_fte
            owners.setdefault(line.join_key, line.owner)
    afford = {(a.rp, a.month): a.affordable_fte for a in affordable}
    afford_owners = {(a.rp, a.month): a.owner for a in affordable}
    placeholder = any(a.is_placeholder for a in affordable)
    return [
        _reconcile(
            "revenue_to_official_atp",
            afford,
            dict(atp_by_rp_month),
            afford_owners,
            tolerance_pct,
            placeholder,
        ),
        _reconcile(
            "account_ambition_to_rp_line", dict(amb), dict(atp_by_key), owners, tolerance_pct
        ),
        _reconcile(
            "skill_demand_to_rp_line", dict(skill_demand), dict(atp_by_key), owners, tolerance_pct
        ),
    ]


def variance_vs_prior(current: float, prior: float) -> float:
    return 100.0 * (current - prior) / max(abs(prior), 1e-9)


@dataclass
class DecisionLog:
    entries: list[dict] = field(default_factory=list)

    def sign_off_breaches(
        self, recs: list[Reconciliation], *, owner_role: str, timestamp: str, rationale: str
    ) -> list[dict]:
        """Record owner sign-off for each tolerance breach; never auto-approve."""
        if not owner_role or not rationale:
            raise ValueError("owner_role and rationale are required")
        made = []
        for rec in recs:
            if not rec.within_tolerance():
                entry = {
                    "seq": len(self.entries) + 1,
                    "reconciliation": rec.name,
                    "variance_pct": round(rec.variance_pct, 2),
                    "owner_role": owner_role,
                    "sign_off": True,
                    "timestamp": timestamp,
                    "rationale": rationale,
                    "rule_set_version": RULE_SET_VERSION,
                }
                self.entries.append(entry)
                made.append(entry)
        return made


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ambition = [
        AmbitionLine("acct_alpha", "rp_sap", "skill_sap_abap", "2027-02", 12),
        AmbitionLine("acct_beta", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
        AmbitionLine("acct_gamma", "rp_sap", "skill_unmapped", "2027-02", 2),  # planted
    ]
    atp = [
        AtpLine("atp_1", "rp_sap", "skill_sap_abap", "2027-02", 10),
        AtpLine("atp_2", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
        AtpLine(
            "atp_draft", "rp_sap", "skill_sap_abap", "2027-02", 99, official_submission_flag=False
        ),  # draft must not count
    ]
    affordable = [
        AffordableLine("rp_sap", "2027-02", 1_000_000, 0.09, 10),
        AffordableLine("rp_oracle", "2027-02", 800_000, 0.06, 8),
    ]
    skill_demand = {
        ("rp_sap", "skill_sap_abap", "2027-02"): 10.0,
        ("rp_oracle", "skill_oracle_fusion", "2027-02"): 8.0,
    }
    recs = run_all(ambition, atp, affordable, skill_demand)
    for rec in recs:
        logger.info("%s %s", rec.summary(), rec.exceptions)
    assert any(e["key"][1] == "skill_unmapped" for e in recs[1].exceptions)
    assert recs[1].matched_total == 18 and recs[1].unmatched_total == 4
    assert recs[2].within_tolerance()
    assert recs[0].placeholder is True  # placeholder ratio flagged, not hidden
    assert all(e["owner"] and e["suggested_action"] for rec in recs for e in rec.exceptions)
    assert ambition[0].provenance["row_hash"] and ambition[0].spine_line_id
    assert canonicalise("ABAP", {"ABAP": "skill_sap_abap"}) == "skill_sap_abap"
    assert canonicalise("mystery", {"ABAP": "skill_sap_abap"}) is None
    assert variance_vs_prior(22, 20) == 10.0
    log = DecisionLog()
    made = log.sign_off_breaches(
        recs,
        owner_role="planning_lead_role",
        timestamp="2027-01-08T00:00:00Z",
        rationale="synthetic planted mismatch reviewed",
    )
    assert made and all(e["sign_off"] for e in made)
    try:
        AmbitionLine("acct_x", "rp_sap", "skill_x", "2027-02", -1)
        raise AssertionError("negative demand accepted")
    except ValueError:
        pass
    logger.info("OK")
