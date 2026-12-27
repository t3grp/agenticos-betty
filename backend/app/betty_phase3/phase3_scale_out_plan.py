"""Scale-out plan (beyond pilot RPs). Synthetic data only, stdlib only.

Spec: betty-docs/phase3/phase3-scale-out-plan.md
Gate-checked RP onboarding in waves; thresholds are configuration pending
workshop decision. State transitions are gated, never date-only. Agents
draft readiness reports; a named RP owner accepts go-live. Rollback
(suspend) never deletes data or touches signed-off cycles.
"""

import copy
import logging
import re
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

STATES = ("NOT_STARTED", "MAPPING", "EXTRACT_TRIAL", "PARALLEL_RUN", "LIVE", "SUSPENDED")
THRESHOLDS = {
    "mapping_coverage_pct": 98.0,
    "quarantine_pct_max": 2.0,
    "unmatched_join_pct_max": 2.0,
    "trial_cycles_min": 2,
}
_CYCLE_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
# Gate that must pass to ENTER each state (LIVE requires every gate).
_ENTRY_GATE = {"EXTRACT_TRIAL": "mapping", "PARALLEL_RUN": "extract_trial"}
# Re-entry after suspension re-runs gates 2-5 (extract trial .. sign-off).
_REENTRY_GATES = ("extract_trial", "join_quality", "parallel_run", "signoff_ready")


@dataclass
class RpOnboarding:
    rp: str
    state: str = "NOT_STARTED"
    mapping_version: str = "v1"
    metrics: dict = field(default_factory=dict)
    signed_off_cycles: list = field(default_factory=list)  # readable if SUSPENDED
    owner_role: str = "role:rp-lead"
    go_live_cycle: str = ""  # official only from the NEXT cycle
    daily_state: str = "NOT_STARTED"  # daily cadence scales separately
    gate_history: dict = field(default_factory=dict)  # cycle -> frozen report
    decision_log: list = field(default_factory=list)

    def __post_init__(self):
        if self.state not in STATES or self.daily_state not in STATES:
            raise ValueError(f"unknown state {self.state!r}/{self.daily_state!r}")

    def gate_report(self, thresholds=None) -> dict:
        t = {**THRESHOLDS, **(thresholds or {})}
        m = self.metrics
        evidence = {
            "mapping_coverage_pct": m.get("mapping_coverage_pct"),
            "mapping_owner": m.get("mapping_owner"),
            "trial_cycles": m.get("trial_cycles"),
            "quarantine_pct": m.get("quarantine_pct"),
            "unmatched_join_pct": m.get("unmatched_join_pct"),
            "exception_owner": m.get("exception_owner"),
            "parallel_reconciled": bool(m.get("parallel_reconciled")),
            "signatories_registered": bool(m.get("signatories_registered")),
            "mock_signoff_done": bool(m.get("mock_signoff_done")),
            "owner_accepted": bool(m.get("owner_accepted")),
        }
        gates = {
            "mapping": (
                m.get("mapping_coverage_pct", 0) >= t["mapping_coverage_pct"]
                and bool(m.get("mapping_owner"))
            ),
            "extract_trial": (
                m.get("trial_cycles", 0) >= t["trial_cycles_min"]
                and m.get("quarantine_pct", 100) < t["quarantine_pct_max"]
                and bool(m.get("provenance_complete", True))
            ),
            "join_quality": (
                m.get("unmatched_join_pct", 100) < t["unmatched_join_pct_max"]
                and bool(m.get("exception_owner"))
            ),
            "parallel_run": bool(m.get("parallel_reconciled")),
            "signoff_ready": (
                bool(m.get("signatories_registered")) and bool(m.get("mock_signoff_done"))
            ),
            "owner_acceptance": bool(m.get("owner_accepted")),
        }
        blockers = [g for g, ok in gates.items() if not ok]
        return {
            "rp": self.rp,
            "state": self.state,
            "mapping_version": self.mapping_version,
            "gates": gates,
            "evidence": evidence,
            "thresholds": t,
            "blockers": blockers,
            "owner_role": self.owner_role,
            "next_gate": blockers[0] if blockers else None,
            "ready_for_live": not blockers,
        }

    def record_gate_report(self, cycle: str) -> dict:
        """Freeze a cycle's gate report under its mapping version; later
        mapping releases never alter a prior cycle's report."""
        if not _CYCLE_RE.match(cycle or ""):
            raise ValueError(f"invalid cycle {cycle!r}, expected YYYY-MM")
        report = copy.deepcopy(self.gate_report())
        report["cycle"] = cycle
        self.gate_history[cycle] = report
        return copy.deepcopy(report)

    def release_mapping(self, new_version: str, effective_cycle: str, actor: str):
        """Versioned mapping release; historical cycles keep their version."""
        if str(actor).startswith("agent:"):
            raise PermissionError("mapping releases need a named owner, not an agent")
        if not _CYCLE_RE.match(effective_cycle or ""):
            raise ValueError("effective_cycle must be YYYY-MM")
        old = self.mapping_version
        self.mapping_version = new_version
        self.decision_log.append(
            {
                "action": "mapping_release",
                "actor": actor,
                "from_version": old,
                "to_version": new_version,
                "effective_cycle": effective_cycle,
            }
        )
        return new_version

    def advance(self, target: str, actor: str = "", cycle: str = "") -> str:
        if target not in STATES:
            raise ValueError(f"unknown state {target!r}")
        if target == "SUSPENDED":  # rollback: stop new official, keep history
            if self.state != "LIVE":
                raise ValueError(f"only LIVE can suspend, not {self.state}")
            if str(actor).startswith("agent:"):
                raise PermissionError("suspend needs a named owner")
            self.state = "SUSPENDED"
            self.decision_log.append({"action": "suspend", "actor": actor, "cycle": cycle})
            return self.state
        if self.state == "SUSPENDED":
            # Re-entry re-runs gates 2-5, then returns via PARALLEL_RUN.
            if target != "PARALLEL_RUN":
                raise ValueError("suspended RP re-enters at PARALLEL_RUN")
            report = self.gate_report()
            failing = [g for g in _REENTRY_GATES if not report["gates"][g]]
            if failing:
                raise ValueError(f"{self.rp} re-entry blocked: {failing}")
            self.state = target
            return self.state
        if self.state == "LIVE":
            raise ValueError("LIVE only transitions to SUSPENDED")
        if STATES.index(target) != STATES.index(self.state) + 1:
            raise ValueError(f"no skipping: {self.state} -> {target}")
        report = self.gate_report()
        if target == "LIVE":
            if not report["ready_for_live"]:
                raise ValueError(f"{self.rp} blocked: {report['blockers']}")
            if str(actor).startswith("agent:"):
                raise PermissionError("go-live acceptance needs a named RP owner")
            if cycle and not _CYCLE_RE.match(cycle):
                raise ValueError("go-live cycle must be YYYY-MM")
            self.go_live_cycle = cycle  # official from the NEXT cycle
            self.decision_log.append({"action": "go_live", "actor": actor, "cycle": cycle})
        elif target in _ENTRY_GATE and not report["gates"][_ENTRY_GATE[target]]:
            raise ValueError(
                f"{self.rp} blocked entering {target}: gate {_ENTRY_GATE[target]} failing"
            )
        self.state = target
        return self.state

    def can_start_official_cycle(self, cycle: str) -> bool:
        """No retroactive official: LIVE only, and cycle after go-live."""
        if not _CYCLE_RE.match(cycle or ""):
            raise ValueError("cycle must be YYYY-MM")
        return self.state == "LIVE" and (not self.go_live_cycle or cycle > self.go_live_cycle)

    def advance_daily(self, target: str) -> str:
        """Daily channel-routing cadence scales separately from monthly."""
        if target not in STATES or target == "SUSPENDED":
            raise ValueError(f"invalid daily target {target!r}")
        if STATES.index(target) != STATES.index(self.daily_state) + 1:
            raise ValueError(f"no skipping (daily): {self.daily_state} -> {target}")
        self.daily_state = target
        return self.daily_state


def wave_plan(
    rps: list, batch_size: int = 2, capacity: dict | None = None, guardrails: dict | None = None
) -> list:
    """Ordered waves by readiness; a blocked RP never locks the wave for
    others. Breaching a capacity guardrail pauses NEW wave starts only --
    live RPs are unaffected."""
    if batch_size < 1:
        raise ValueError("batch_size must be >= 1")
    capacity, guardrails = capacity or {}, guardrails or {}
    breached = sorted(k for k, limit in guardrails.items() if capacity.get(k, 0) > limit)
    reports = sorted((r.gate_report() for r in rps), key=lambda g: (len(g["blockers"]), g["rp"]))
    waves = []
    for i in range(0, len(reports), batch_size):
        batch = reports[i : i + batch_size]
        waves.append(
            {
                "wave": i // batch_size,
                "rps": [g["rp"] for g in batch],
                "blockers": {g["rp"]: g["blockers"] for g in batch if g["blockers"]},
                "ready": [g["rp"] for g in batch if g["ready_for_live"]],
                "paused": bool(breached) and i > 0,
                "guardrail_breaches": breached if i > 0 else [],
            }
        )
    return waves


def readiness(rps: list) -> list:
    """All RPs by state, with blockers, owners, and next gate."""
    out = []
    for r in sorted(rps, key=lambda x: (STATES.index(x.state), x.rp)):
        g = r.gate_report()
        out.append(
            {
                "rp": r.rp,
                "state": r.state,
                "daily_state": r.daily_state,
                "blockers": g["blockers"],
                "next_gate": g["next_gate"],
                "owner_role": r.owner_role,
                "signed_off_cycles": list(r.signed_off_cycles),
            }
        )
    return out


def cross_rp_view_allowed(actor_role: str, granted_roles=()) -> str:
    """RP-scoped by default; cross-RP is aggregate-only unless granted."""
    return "detail" if actor_role in granted_roles else "aggregate_only"


def synthetic():
    good = {
        "mapping_coverage_pct": 99.0,
        "mapping_owner": "role:tpno",
        "trial_cycles": 2,
        "quarantine_pct": 0.5,
        "unmatched_join_pct": 0.8,
        "exception_owner": "role:rp-lead",
        "parallel_reconciled": True,
        "signatories_registered": True,
        "mock_signoff_done": True,
        "owner_accepted": True,
        "provenance_complete": True,
    }
    pilot = RpOnboarding("RP-A", "PARALLEL_RUN", metrics=dict(good), signed_off_cycles=["2027-01"])
    pilot_b = RpOnboarding("RP-B", "PARALLEL_RUN", metrics=dict(good))
    blocked = RpOnboarding("RP-C", "EXTRACT_TRIAL", metrics={**good, "unmatched_join_pct": 7.5})
    return pilot, pilot_b, blocked


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    pilot, pilot_b, blocked = synthetic()
    # Every single failing gate blocks LIVE (test per gate).
    breaks = {
        "mapping": {"mapping_coverage_pct": 90.0},
        "extract_trial": {"quarantine_pct": 9.0},
        "join_quality": {"unmatched_join_pct": 7.5},
        "parallel_run": {"parallel_reconciled": False},
        "signoff_ready": {"mock_signoff_done": False},
        "owner_acceptance": {"owner_accepted": False},
    }
    for gate, patch in breaks.items():
        rp = RpOnboarding("RP-X", "PARALLEL_RUN", metrics={**pilot.metrics, **patch})
        try:
            rp.advance("LIVE", actor="user:owner", cycle="2027-02")
            raise AssertionError(f"{gate} should block LIVE")
        except ValueError as e:
            assert gate in str(e), (gate, e)
    # Blocked RP held at EXTRACT_TRIAL with named blocker; others proceed.
    assert blocked.gate_report()["blockers"] == ["join_quality"]
    try:
        blocked.advance("PARALLEL_RUN")
        # extract_trial gate passes; join quality blocks LIVE, not entry
    except ValueError:
        raise AssertionError("parallel entry should not be join-gated") from None
    blocked.state = "EXTRACT_TRIAL"  # held: not advanced toward LIVE
    assert pilot.advance("LIVE", actor="user:owner", cycle="2027-02") == "LIVE"
    assert pilot_b.advance("LIVE", actor="user:owner", cycle="2027-02") == "LIVE"
    # No retroactive official; official from next cycle only.
    assert pilot.can_start_official_cycle("2027-02") is False
    assert pilot.can_start_official_cycle("2027-03") is True
    # Agent cannot accept go-live.
    agent_rp = RpOnboarding("RP-Y", "PARALLEL_RUN", metrics=dict(pilot.metrics))
    try:
        agent_rp.advance("LIVE", actor="agent:planner", cycle="2027-02")
        raise AssertionError("agent go-live must be refused")
    except PermissionError:
        pass
    # Mapping version change does not alter a prior cycle's gate report.
    frozen = pilot.record_gate_report("2027-01")
    pilot.release_mapping("v2", "2027-03", actor="user:mapping-owner")
    assert pilot.gate_history["2027-01"]["mapping_version"] == "v1"
    assert frozen["mapping_version"] == "v1" and pilot.mapping_version == "v2"
    # Suspend: no new official cycle; signed-off history still readable.
    assert pilot.advance("SUSPENDED", actor="user:owner") == "SUSPENDED"
    assert pilot.can_start_official_cycle("2027-04") is False
    assert pilot.signed_off_cycles == ["2027-01"]
    assert pilot.advance("PARALLEL_RUN") == "PARALLEL_RUN"  # re-entry gates pass
    assert pilot.advance("LIVE", actor="user:owner", cycle="2027-04") == "LIVE"
    # Daily cadence independent of monthly LIVE.
    assert pilot.daily_state == "NOT_STARTED"
    assert pilot.advance_daily("MAPPING") == "MAPPING"
    # Waves: blocked RP doesn't lock others; guardrail pauses new starts.
    waves = wave_plan(
        [blocked, pilot, pilot_b],
        batch_size=2,
        capacity={"rows_per_cycle": 10**7},
        guardrails={"rows_per_cycle": 10**6},
    )
    assert waves[0]["ready"] and waves[1]["paused"] is True
    assert readiness([blocked, pilot])[0]["rp"] in ("RP-A", "RP-C")
    assert cross_rp_view_allowed("role:rp-lead") == "aggregate_only"
    assert (
        cross_rp_view_allowed("role:planning-lead", granted_roles=("role:planning-lead",))
        == "detail"
    )
    for g in readiness([blocked, pilot, pilot_b]):
        logger.info("%s", g)
    logger.info("waves: %s", waves)
    logger.info("OK")
