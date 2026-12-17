"""Betty Phase 3 - demand translation & reconciliations. Synthetic only.

Option A composite join (rp+skill_id+month[+account_id]) with Option B
surrogate spine_line_id stored from day one. Three reconciliations, each
emitting matched/unmatched totals, variance %, exceptions with owners.
"""
from __future__ import annotations

import itertools
from collections import defaultdict
from dataclasses import dataclass, field

TOLERANCE_PCT = 1.0
_counter = itertools.count(1)


@dataclass
class AmbitionLine:
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    owner: str = "cg_lead_role"
    spine_line_id: str = field(default_factory=lambda: f"spine_{next(_counter):04d}")

    @property
    def join_key(self) -> tuple:
        return (self.rp, self.skill_id, self.month)


@dataclass
class AtpLine:
    atp_line_id: str
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official_submission_flag: bool = True
    owner: str = "rp_lead_role"
    spine_line_id: str = field(default_factory=lambda: f"spine_{next(_counter):04d}")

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

    @property
    def affordable_fte(self) -> float:
        # Placeholder cap ~1/3 of revenue growth; flag until real extract lands.
        return self.headcount_baseline * (1 + self.revenue_growth_rate / 3)


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[dict]

    def within_tolerance(self) -> bool:
        return abs(self.variance_pct) <= TOLERANCE_PCT and not self.exceptions


def _reconcile(name: str, left: dict, right: dict, owners: dict) -> Reconciliation:
    keys = set(left) | set(right)
    matched = sum(min(left.get(k, 0.0), right.get(k, 0.0)) for k in keys)
    unmatched = sum(abs(left.get(k, 0.0) - right.get(k, 0.0)) for k in keys)
    total_right = sum(right.values())
    variance = 100.0 * (sum(left.values()) - total_right) / max(abs(total_right), 1e-9)
    exceptions = [
        {"key": k, "left": left.get(k, 0.0), "right": right.get(k, 0.0),
         "delta": left.get(k, 0.0) - right.get(k, 0.0),
         "owner": owners.get(k, "planning_lead_role")}
        for k in sorted(keys) if abs(left.get(k, 0.0) - right.get(k, 0.0)) > 1e-9
    ]
    return Reconciliation(name, matched, unmatched, variance, exceptions)


def run_all(ambition: list[AmbitionLine], atp: list[AtpLine],
            affordable: list[AffordableLine],
            skill_demand: dict[tuple, float]) -> list[Reconciliation]:
    amb: dict[tuple, float] = defaultdict(float)
    owners: dict[tuple, str] = {}
    for line in ambition:
        amb[line.join_key] += line.demand_fte
        owners[line.join_key] = line.owner
    atp_by_key: dict[tuple, float] = defaultdict(float)
    atp_by_rp_month: dict[tuple, float] = defaultdict(float)
    for line in atp:
        if line.official_submission_flag:
            atp_by_key[line.join_key] += line.atp_fte
            atp_by_rp_month[(line.rp, line.month)] += line.atp_fte
    afford = {(a.rp, a.month): a.affordable_fte for a in affordable}
    return [
        _reconcile("revenue_to_official_atp", afford, dict(atp_by_rp_month), {}),
        _reconcile("account_ambition_to_rp_line", dict(amb), dict(atp_by_key), owners),
        _reconcile("skill_demand_to_rp_line", skill_demand, dict(atp_by_key), owners),
    ]


if __name__ == "__main__":
    ambition = [
        AmbitionLine("acct_alpha", "rp_sap", "skill_sap_abap", "2027-02", 12),
        AmbitionLine("acct_beta", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
        AmbitionLine("acct_gamma", "rp_sap", "skill_unmapped", "2027-02", 2),  # planted mismatch
    ]
    atp = [
        AtpLine("atp_1", "rp_sap", "skill_sap_abap", "2027-02", 10),
        AtpLine("atp_2", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
    ]
    affordable = [AffordableLine("rp_sap", "2027-02", 1_000_000, 0.09, 10),
                  AffordableLine("rp_oracle", "2027-02", 800_000, 0.06, 8)]
    skill_demand = {("rp_sap", "skill_sap_abap", "2027-02"): 10,
                    ("rp_oracle", "skill_oracle_fusion", "2027-02"): 8}
    for rec in run_all(ambition, atp, affordable, skill_demand):
        print(f"{rec.name}: matched={rec.matched_total} unmatched={rec.unmatched_total} "
              f"variance={rec.variance_pct:.2f}% exceptions={rec.exceptions}")
    recs = run_all(ambition, atp, affordable, skill_demand)
    assert any(e["key"][1] == "skill_unmapped" for e in recs[1].exceptions)
    print("OK")
