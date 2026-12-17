"""Scale-out plan — scaffold. Synthetic data only, stdlib only.
Spec: ../specs/phase3-scale-out-plan.md
Gate-checked RP onboarding; thresholds are config pending workshop decision.
"""
from __future__ import annotations
from dataclasses import dataclass, field

STATES = ("NOT_STARTED", "MAPPING", "EXTRACT_TRIAL", "PARALLEL_RUN", "LIVE", "SUSPENDED")
THRESHOLDS = dict(mapping_coverage_pct=98.0, quarantine_pct_max=2.0,
                  unmatched_join_pct_max=2.0, trial_cycles_min=2)

@dataclass
class RpOnboarding:
    rp: str
    state: str = "NOT_STARTED"
    mapping_version: str = "v1"
    metrics: dict = field(default_factory=dict)
    signed_off_cycles: list = field(default_factory=list)  # readable even if SUSPENDED

    def gate_report(self, t=THRESHOLDS) -> dict:
        m = self.metrics
        gates = {
            "mapping": m.get("mapping_coverage_pct", 0) >= t["mapping_coverage_pct"]
                       and bool(m.get("mapping_owner")),
            "extract_trial": m.get("trial_cycles", 0) >= t["trial_cycles_min"]
                             and m.get("quarantine_pct", 100) < t["quarantine_pct_max"],
            "join_quality": m.get("unmatched_join_pct", 100) < t["unmatched_join_pct_max"]
                            and bool(m.get("exception_owner")),
            "parallel_run": bool(m.get("parallel_reconciled")),
            "signoff_ready": bool(m.get("signatories_registered")) and bool(m.get("mock_signoff_done")),
            "owner_acceptance": bool(m.get("owner_accepted")),
        }
        return {"rp": self.rp, "state": self.state, "mapping_version": self.mapping_version,
                "gates": gates, "blockers": [g for g, ok in gates.items() if not ok],
                "ready_for_live": all(gates.values())}

    def advance(self, target: str) -> str:
        if target == "SUSPENDED":  # rollback: stop new official cycles, keep history
            assert self.state == "LIVE"
            self.state = "SUSPENDED"; return self.state
        assert STATES.index(target) == STATES.index(self.state) + 1, \
            f"no skipping: {self.state} -> {target}"
        if target == "LIVE" and not self.gate_report()["ready_for_live"]:
            raise ValueError(f"{self.rp} blocked: {self.gate_report()['blockers']}")
        self.state = target; return self.state

def wave_plan(rps: list) -> list:
    """Order by readiness; blocked RPs don't lock the wave for others."""
    return sorted((r.gate_report() for r in rps),
                  key=lambda g: (len(g["blockers"]), g["rp"]))

def synthetic():
    good = dict(mapping_coverage_pct=99.0, mapping_owner="role:tpno",
                trial_cycles=2, quarantine_pct=0.5, unmatched_join_pct=0.8,
                exception_owner="role:rp-lead", parallel_reconciled=True,
                signatories_registered=True, mock_signoff_done=True,
                owner_accepted=True)
    pilot = RpOnboarding("RP-A", "PARALLEL_RUN", metrics=dict(good),
                         signed_off_cycles=["2027-01"])
    blocked = RpOnboarding("RP-C", "EXTRACT_TRIAL",
                           metrics={**good, "unmatched_join_pct": 7.5})
    return pilot, blocked

if __name__ == "__main__":
    pilot, blocked = synthetic()
    assert pilot.advance("LIVE") == "LIVE"
    try:
        blocked.state = "PARALLEL_RUN"; blocked.advance("LIVE")
        raise AssertionError("should block")
    except ValueError as e:
        assert "join_quality" in str(e)
    assert pilot.advance("SUSPENDED") == "SUSPENDED"
    assert pilot.signed_off_cycles == ["2027-01"]  # history survives rollback
    for g in wave_plan([blocked, pilot]): print(g)
    print("OK")
