"""Betty Phase 3 production UAT/handover scaffold. Synthetic only, stdlib only.

Registers UAT-01..UAT-09 from specs/phase3-production-uat-handover.md,
computes the three reconciliations on synthetic totals, and evaluates the
MVP exit gate. No network, no secrets, no real person/client data.
"""
from __future__ import annotations

import json
from dataclasses import dataclass


@dataclass
class UatCase:
    case_id: str
    title: str
    passed: bool | None = None
    accepted_risk_signed: bool = False
    evidence: str = ""


UAT_CASES = [
    UatCase("UAT-01", "Load all 5 extracts with provenance"),
    UatCase("UAT-02", "Reject duplicate PK / missing column / invalid rp"),
    UatCase("UAT-03", "Quarantine unmatched/negative/stale rows"),
    UatCase("UAT-04", "Three reconciliations within threshold or explained"),
    UatCase("UAT-05", "Commitment blocked without sign-off"),
    UatCase("UAT-06", "Affordability placeholder flag without revenue extract"),
    UatCase("UAT-07", "Rules sprint accepted with SAP+Oracle examples"),
    UatCase("UAT-08", "Rollback reproduces prior cycle totals"),
    UatCase("UAT-09", "Feb daily extract vs connector decision recorded"),
]


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    owner_role: str

    @property
    def variance_pct(self) -> float:
        total = self.matched_total + self.unmatched_total
        return round(100.0 * self.unmatched_total / total, 2) if total else 0.0


def synthetic_reconciliations() -> list[Reconciliation]:
    return [
        Reconciliation("revenue_to_atp", 980.0, 20.0, "TSC/Finance"),
        Reconciliation("ambition_to_rp_line", 460.0, 40.0, "CG Lead"),
        Reconciliation("skill_demand_to_rp_line", 300.0, 0.0, "TP&O"),
    ]


def exit_gate(cases: list[UatCase], security_gate: str,
              recs: list[Reconciliation], variance_threshold_pct: float = 5.0) -> dict:
    blockers = [c.case_id for c in cases
                if not (c.passed or c.accepted_risk_signed)]
    if security_gate != "PASS":
        blockers.append("security-review")
    drift = [r.name for r in recs if r.variance_pct > variance_threshold_pct]
    return {"gate": "PASS" if not blockers and not drift else "HOLD",
            "uat_blockers": blockers, "reconciliation_drift": drift,
            "reconciliations": [{**r.__dict__, "variance_pct": r.variance_pct} for r in recs]}


if __name__ == "__main__":
    demo = [UatCase(c.case_id, c.title, passed=True, evidence="synthetic") for c in UAT_CASES]
    print(json.dumps(exit_gate(demo, "PASS", synthetic_reconciliations()), indent=2))
