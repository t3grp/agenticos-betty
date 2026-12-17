#!/usr/bin/env python3
"""Betty Phase 3 scaffold: pilot support & RP review.

Synthetic data only (fictional accounts/skills); safe for a public repo.
Stdlib only. Run: python3 phase3-pilot-support-rp-review.py

Models: monthly cycle per RP -> draft brief -> exception queue ->
owner sign-off gate (blocking exceptions need waiver) -> decision log.
Agents draft; named owners sign off. No autonomous commits.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

PILOT_RPS = ("SAP", "Oracle")
UNMATCHED_GATE_PCT = 5.0  # workshop to confirm


@dataclass
class AmbitionLine:
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    source: str = "synthetic-ap27"
    extract_date: str = "2027-01-08"
    owner_role: str = "CG Lead"


@dataclass
class AtpLine:
    atp_line_id: str
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official_submission_flag: bool = True
    source: str = "synthetic-atp"
    extract_date: str = "2027-01-08"
    owner_role: str = "RP Lead"


@dataclass
class Exception_:
    kind: str
    spine_ref: str
    fte_impact: float
    owner_role: str
    blocking: bool = True
    state: str = "open"


@dataclass
class Decision:
    decision_id: str
    spine_ref: str
    owner_role: str
    sign_off: str  # accepted | waived | returned
    timestamp: str
    rationale: str


@dataclass
class ReviewCycle:
    cycle_id: str
    rp: str
    month: str
    affordability_present: bool = True
    state: str = "draft"
    exceptions: list = field(default_factory=list)
    decisions: list = field(default_factory=list)
    brief: dict = field(default_factory=dict)


def synthetic_extracts(rp: str):
    """Fictional lines; SAP carries a planted unmatched skill."""
    ambition = [
        AmbitionLine("ACCT-SYN-001", rp, "SKILL-SYN-CORE", "2027-02", 40.0),
        AmbitionLine("ACCT-SYN-002", rp, "SKILL-SYN-DATA", "2027-02", 25.0),
    ]
    atp = [
        AtpLine(f"ATP-SYN-{rp}-1", rp, "SKILL-SYN-CORE", "2027-02", 38.0),
        AtpLine(f"ATP-SYN-{rp}-2", rp, "SKILL-SYN-DATA", "2027-02", 24.0),
    ]
    if rp == "SAP":  # planted taxonomy mismatch -> exception, never force-match
        ambition.append(
            AmbitionLine("ACCT-SYN-003", rp, "SKILL-SYN-UNKNOWN", "2027-02", 10.0)
        )
    return ambition, atp


def draft_brief(cycle: ReviewCycle, ambition, atp) -> dict:
    atp_keys = {(a.rp, a.skill_id, a.month) for a in atp}
    total = sum(a.demand_fte for a in ambition)
    unmatched = [a for a in ambition if (a.rp, a.skill_id, a.month) not in atp_keys]
    unmatched_fte = sum(a.demand_fte for a in unmatched)
    for a in unmatched:
        cycle.exceptions.append(
            Exception_("unmatched_join", f"{a.account_id}/{a.skill_id}",
                       a.demand_fte, "TP&O Owner")
        )
    unmatched_pct = round(100.0 * unmatched_fte / total, 2) if total else 0.0
    if unmatched_pct > UNMATCHED_GATE_PCT:
        cycle.exceptions.append(
            Exception_("unmatched_gate_breach", cycle.cycle_id,
                       unmatched_fte, "RP Lead")
        )
    cycle.brief = {
        "rp": cycle.rp,
        "month": cycle.month,
        "state": "DRAFT",
        "ambition_fte": {"value": total, "source": "synthetic-ap27",
                         "extract_date": "2027-01-08", "owner": "CG Lead"},
        "atp_fte": {"value": sum(a.atp_fte for a in atp),
                    "source": "synthetic-atp", "extract_date": "2027-01-08",
                    "owner": "RP Lead"},
        "unmatched_join_pct": unmatched_pct,
        "affordability": ("present" if cycle.affordability_present
                          else "PLACEHOLDER RATIOS - extract missing"),
        "decisions_requested": ["accept ambition->ATP gap plan"],
    }
    cycle.state = "in_review"
    return cycle.brief


def sign_off(cycle: ReviewCycle, owner_role: str, rationale: str,
             waive_blocking: bool = False) -> Decision:
    blocking = [e for e in cycle.exceptions if e.blocking and e.state == "open"]
    if blocking and not waive_blocking:
        raise PermissionError(
            f"{cycle.rp}: {len(blocking)} blocking exception(s); "
            "owner waiver with rationale required")
    decision = Decision(
        decision_id=f"DEC-{cycle.cycle_id}-{len(cycle.decisions) + 1}",
        spine_ref=cycle.cycle_id, owner_role=owner_role,
        sign_off="waived" if blocking else "accepted",
        timestamp="2027-01-15T10:00:00+08:00", rationale=rationale)
    cycle.decisions.append(decision)
    cycle.state = "signed_off"
    cycle.brief["state"] = "SIGNED_OFF"
    return decision


def main() -> None:
    results = {}
    for rp in PILOT_RPS:
        # Oracle demo also exercises the placeholder-affordability flag.
        cycle = ReviewCycle(f"CYCLE-{rp}-2027-02", rp, "2027-02",
                            affordability_present=(rp == "SAP"))
        ambition, atp = synthetic_extracts(rp)
        brief = draft_brief(cycle, ambition, atp)
        if rp == "SAP":
            try:
                sign_off(cycle, "RP Lead", "looks fine")
                raise AssertionError("gate should have blocked sign-off")
            except PermissionError:
                pass  # expected: planted mismatch breaches the gate
            sign_off(cycle, "RP Lead",
                     "waive: mapping fix owned by TP&O, due next cycle",
                     waive_blocking=True)
        else:
            assert "PLACEHOLDER" in brief["affordability"]
            sign_off(cycle, "RP Lead", "accept; affordability flagged")
        assert cycle.state == "signed_off" and cycle.decisions
        results[rp] = {"brief": brief,
                       "exceptions": [e.__dict__ for e in cycle.exceptions],
                       "decisions": [d.__dict__ for d in cycle.decisions]}
    print(json.dumps(results, indent=2))
    print("OK: draft -> gate -> sign-off -> decision log (synthetic)")


if __name__ == "__main__":
    main()
