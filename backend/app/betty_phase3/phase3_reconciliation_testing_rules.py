#!/usr/bin/env python3
"""Betty Phase 3 scaffold: reconciliation, testing & rules.

Synthetic data only (planted defects, fictional accounts/skills);
safe for a public repo. Stdlib only.
Run: python3 phase3-reconciliation-testing-rules.py

Models: extract validation (reject file vs quarantine row), the three
reconciliations over the composite join key, registered rules, and a
defect-manifest test oracle.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

PILOT_RPS = {"SAP", "Oracle"}
UNMATCHED_GATE_PCT = 5.0     # workshop to confirm
VARIANCE_GATE_PCT = 10.0     # workshop to confirm
STALE_DAYS = 35
FORBIDDEN_COLUMNS = {"payroll", "compensation", "salary"}  # out of scope


@dataclass
class LoadReport:
    extract: str
    rows_received: int = 0
    accepted: list = field(default_factory=list)
    quarantined: list = field(default_factory=list)  # (row_ref, reason)

    @property
    def unmatched_join_pct(self) -> float:
        total = len(self.accepted) + len(self.quarantined)
        unmatched = sum(1 for _, r in self.quarantined if r == "unmatched_skill")
        return round(100.0 * unmatched / total, 2) if total else 0.0


def validate_extract(name: str, rows: list[dict], required: set,
                     pk: str, known_skills: set) -> LoadReport:
    """Reject whole file on schema/PK/RP/forbidden-column defects;
    quarantine individual bad rows. Never silently drop."""
    if rows and FORBIDDEN_COLUMNS & set(rows[0]):
        raise ValueError(f"{name}: forbidden payroll/comp column - reject file")
    if rows and not required <= set(rows[0]):
        raise ValueError(f"{name}: missing columns {required - set(rows[0])}")
    pks = [r[pk] for r in rows]
    if len(pks) != len(set(pks)):
        raise ValueError(f"{name}: duplicate primary key {pk} - reject file")
    report = LoadReport(name, rows_received=len(rows))
    for r in rows:
        if r.get("rp") not in PILOT_RPS:
            raise ValueError(f"{name}: invalid rp {r.get('rp')} - reject file")
        reason = None
        if r.get("skill_id") not in known_skills:
            reason = "unmatched_skill"
        elif r.get("fte", 0) < 0:
            reason = "negative_fte"
        elif r.get("extract_age_days", 0) > STALE_DAYS:
            reason = "stale_extract"
        (report.quarantined.append((r[pk], reason)) if reason
         else report.accepted.append(r))
    return report


def reconcile(kind: str, left: dict, right: dict) -> dict:
    """left/right: {(rp, skill, month): fte}. Variance never netted."""
    keys = set(left) | set(right)
    matched = sum(min(left.get(k, 0), right.get(k, 0)) for k in keys)
    unmatched = sum(abs(left.get(k, 0) - right.get(k, 0)) for k in keys)
    total = sum(left.values())
    variance_pct = (round(100.0 * (sum(right.values()) - total) / total, 2)
                    if total else 0.0)
    unmatched_pct = round(100.0 * unmatched / total, 2) if total else 0.0
    return {"kind": kind, "matched_fte": matched, "unmatched_fte": unmatched,
            "unmatched_pct": unmatched_pct, "variance_pct": variance_pct,
            "gate_pass": unmatched_pct <= UNMATCHED_GATE_PCT
            and abs(variance_pct) <= VARIANCE_GATE_PCT}


# --- Registered rules (deterministic; agent prose explains, never overrides)
@dataclass
class Rule:
    rule_id: str
    description: str
    owner_role: str
    accepted: bool = True
    version: int = 1


def rule_affordability_cap(revenue_growth: float, headcount_growth: float):
    """Cap: headcount growth <= ~1/3 of revenue growth (workshop formula)."""
    return headcount_growth <= revenue_growth / 3.0 + 1e-9


def rule_reskill_before_buy(reskillable_fte: float, buy_fte: float):
    return buy_fte == 0 or reskillable_fte == 0


RULES = [Rule("RULE-AFFORD-CAP", "headcount growth <= 1/3 revenue growth",
              "TSC/Finance"),
         Rule("RULE-RESKILL-FIRST", "reskill before external buy", "RP Lead")]


def main() -> None:
    known = {"SKILL-SYN-CORE", "SKILL-SYN-DATA"}
    # Planted defects manifest = test oracle.
    ambition_rows = [
        {"line_id": "AMB-1", "rp": "SAP", "skill_id": "SKILL-SYN-CORE",
         "month": "2027-02", "fte": 40.0, "extract_age_days": 3},
        {"line_id": "AMB-2", "rp": "SAP", "skill_id": "SKILL-SYN-UNKNOWN",
         "month": "2027-02", "fte": 10.0, "extract_age_days": 3},
        {"line_id": "AMB-3", "rp": "Oracle", "skill_id": "SKILL-SYN-DATA",
         "month": "2027-02", "fte": -2.0, "extract_age_days": 3},
        {"line_id": "AMB-4", "rp": "Oracle", "skill_id": "SKILL-SYN-CORE",
         "month": "2027-02", "fte": 30.0, "extract_age_days": 60},
    ]
    manifest = {"AMB-2": "unmatched_skill", "AMB-3": "negative_fte",
                "AMB-4": "stale_extract"}
    report = validate_extract("ambition", ambition_rows,
                              {"line_id", "rp", "skill_id", "month", "fte"},
                              "line_id", known)
    assert dict(report.quarantined) == manifest, report.quarantined
    assert [r["line_id"] for r in report.accepted] == ["AMB-1"]

    # Reject-file cases: duplicate PK and forbidden comp column.
    for bad in ([dict(ambition_rows[0]), dict(ambition_rows[0])],
                [dict(ambition_rows[0], salary=1)]):
        try:
            validate_extract("ambition", bad, {"line_id"}, "line_id", known)
            raise AssertionError("should have rejected file")
        except ValueError:
            pass

    demand = {("SAP", "SKILL-SYN-CORE", "2027-02"): 40.0,
              ("Oracle", "SKILL-SYN-CORE", "2027-02"): 30.0}
    atp = {("SAP", "SKILL-SYN-CORE", "2027-02"): 38.0,
           ("Oracle", "SKILL-SYN-CORE", "2027-02"): 30.0}
    affordable = {k: v * 0.9 for k, v in demand.items()}
    recons = [
        reconcile("revenue->official_atp", affordable, atp),
        reconcile("ambition->rp_line", demand, atp),
        reconcile("skill_demand->rp_line", demand, atp),
    ]
    assert recons[1]["matched_fte"] == 68.0 and recons[1]["unmatched_fte"] == 2.0

    # Rule pass/fail cases per pilot RP (synthetic).
    assert rule_affordability_cap(0.09, 0.03) and not rule_affordability_cap(0.09, 0.05)
    assert rule_reskill_before_buy(0, 5) and not rule_reskill_before_buy(3, 5)

    print(json.dumps({
        "load": {"extract": report.extract,
                 "rows_received": report.rows_received,
                 "accepted": len(report.accepted),
                 "quarantined": report.quarantined,
                 "unmatched_join_pct": report.unmatched_join_pct},
        "reconciliations": recons,
        "rules": [r.__dict__ for r in RULES],
    }, indent=2))
    print("OK: planted defects detected; reconciliations + rules pass (synthetic)")


if __name__ == "__main__":
    main()
