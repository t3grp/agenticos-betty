#!/usr/bin/env python3
"""Betty Phase 3 scaffold: learning loop.

Synthetic data only; safe for a public repo. Stdlib only.
Run: python3 phase3-learning-loop.py

Models: forecast-vs-actual scoring -> attribution -> typed improvement
proposals -> owner approval (decision log) -> versioned apply ->
next-cycle verification. Nothing self-modifies; owners approve.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

ATTRIBUTIONS = ("demand_change", "supply_shortfall", "mapping_error",
                "stale_extract", "rule_misfire", "external")


@dataclass
class Outcome:
    spine_ref: str  # rp/skill/month
    cycle: str
    forecast_fte: float
    actual_fte: float
    attribution: str = "unattributed"
    placeholder_affordability: bool = False

    @property
    def signed_error(self) -> float:
        return round(self.actual_fte - self.forecast_fte, 2)

    @property
    def abs_pct_error(self) -> float:
        if self.forecast_fte == 0:
            return 0.0
        return round(100.0 * abs(self.signed_error) / self.forecast_fte, 2)


@dataclass
class Proposal:
    proposal_id: str
    kind: str  # mapping | rule | extract | agent
    target_ref: str
    change: str
    evidence: str
    owner_role: str
    state: str = "proposed"  # proposed | accepted | rejected
    rationale: str = ""
    effective_cycle: str = ""
    verified_effect: str = "pending"


@dataclass
class LearningLoop:
    decisions: list = field(default_factory=list)
    versions: dict = field(default_factory=lambda: {"mapping": 1, "rule": 1})

    def score(self, outcomes):
        """MAPE over learnable outcomes; placeholder cycles excluded."""
        learnable = [o for o in outcomes if not o.placeholder_affordability]
        mape = (round(sum(o.abs_pct_error for o in learnable) / len(learnable), 2)
                if learnable else None)
        return {"n": len(learnable), "excluded_placeholder":
                len(outcomes) - len(learnable), "forecast_mape_pct": mape}

    def propose_from(self, outcomes, unmatched_aliases):
        proposals = []
        for alias in unmatched_aliases:  # recurring exception -> mapping fix
            proposals.append(Proposal(
                f"PROP-MAP-{len(proposals) + 1}", "mapping", alias,
                f"add canonical alias for {alias}",
                "unmatched in prior cycle exception queue", "TP&O Owner"))
        for o in outcomes:
            if o.attribution == "rule_misfire" and o.abs_pct_error > 10:
                proposals.append(Proposal(
                    f"PROP-RULE-{len(proposals) + 1}", "rule", o.spine_ref,
                    "review convergence threshold for this skill",
                    f"abs error {o.abs_pct_error}% attributed rule_misfire",
                    "Rule Owner"))
        return proposals

    def decide(self, proposal: Proposal, accept: bool, rationale: str,
               effective_cycle: str = "") -> Proposal:
        proposal.state = "accepted" if accept else "rejected"
        proposal.rationale = rationale
        if accept:
            proposal.effective_cycle = effective_cycle
            if proposal.kind in self.versions:
                self.versions[proposal.kind] += 1  # versioned apply
        self.decisions.append({
            "decision_id": f"DEC-{proposal.proposal_id}",
            "spine_ref": proposal.target_ref, "owner": proposal.owner_role,
            "sign_off": proposal.state, "rationale": rationale,
            "effective_cycle": proposal.effective_cycle})
        return proposal

    @staticmethod
    def verify(proposal: Proposal, before_pct: float, after_pct: float):
        proposal.verified_effect = (
            f"effective: {before_pct}% -> {after_pct}%"
            if after_pct < before_pct else
            f"NOT effective: {before_pct}% -> {after_pct}% - flag rollback")
        return proposal.verified_effect


def main() -> None:
    loop = LearningLoop()
    outcomes = [  # cycle 2027-02 actuals vs cycle 2027-01 forecasts (synthetic)
        Outcome("SAP/SKILL-SYN-CORE/2027-02", "2027-02", 38.0, 36.0,
                "supply_shortfall"),
        Outcome("SAP/SKILL-SYN-DATA/2027-02", "2027-02", 24.0, 19.0,
                "rule_misfire"),
        Outcome("Oracle/SKILL-SYN-CORE/2027-02", "2027-02", 30.0, 30.0,
                "demand_change"),
        Outcome("Oracle/AFFORDABILITY/2027-02", "2027-02", 10.0, 4.0,
                "external", placeholder_affordability=True),  # not learned from
    ]
    for o in outcomes:
        assert o.attribution in ATTRIBUTIONS
    metrics = loop.score(outcomes)
    assert metrics["excluded_placeholder"] == 1 and metrics["n"] == 3

    proposals = loop.propose_from(outcomes, ["SKILL-SYN-UNKNOWN"])
    assert {p.kind for p in proposals} == {"mapping", "rule"}
    loop.decide(proposals[0], True, "alias confirmed by TP&O", "2027-03")
    loop.decide(proposals[1], False, "one cycle is not enough evidence")
    assert loop.versions == {"mapping": 2, "rule": 1}
    # Next cycle: unmatched join % falls after the mapping fix.
    effect = loop.verify(proposals[0], before_pct=13.33, after_pct=0.0)
    assert effect.startswith("effective")

    print(json.dumps({
        "metrics": metrics,
        "outcomes": [{**o.__dict__, "signed_error": o.signed_error,
                      "abs_pct_error": o.abs_pct_error} for o in outcomes],
        "proposals": [p.__dict__ for p in proposals],
        "versions": loop.versions, "decisions": loop.decisions,
    }, indent=2))
    print("OK: score -> attribute -> propose -> approve -> verify (synthetic)")


if __name__ == "__main__":
    main()
