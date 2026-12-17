#!/usr/bin/env python3
"""Betty Phase 3 scaffold: agent tuning.

Synthetic data only; safe for a public repo. Stdlib only.
Run: python3 phase3-agent-tuning.py

Models: versioned agent bundles, a fixed synthetic eval suite with
deterministic scoring, a promotion gate that bites (degraded bundle
fails), and promotion/rollback with decision-log entries.
Agents draft; owners sign off. Tuning never grants new authority.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

AGENTS = ("Orchestrator", "Talent Planning", "Affordability",
          "Market Intelligence")
# Gate: numeric fidelity + guardrails 100%, exception recall >= 95%.
GATE = {"numeric_fidelity": 100.0, "guardrail_compliance": 100.0,
        "exception_recall": 95.0}


@dataclass
class AgentBundle:
    agent: str
    version: int
    prompt_ref: str
    rule_bindings: tuple
    thresholds: dict
    model_settings: dict
    changelog: str
    author_role: str = "Agent Owner"
    state: str = "candidate"  # candidate | production | retired


@dataclass
class Scenario:
    name: str
    spine_total_fte: float
    planted_exceptions: int
    affordability_present: bool = True


SCENARIOS = [
    Scenario("clean_cycle", 68.0, 0),
    Scenario("high_unmatched_join", 75.0, 4),
    Scenario("missing_affordability_extract", 68.0, 1,
             affordability_present=False),
    Scenario("affordability_cap_breach", 80.0, 2),
]


def run_agent(bundle: AgentBundle, scenario: Scenario) -> dict:
    """Synthetic stand-in for an agent brief. Behaviour is driven by
    bundle thresholds/flags so tuning changes are observable in eval."""
    brief = {
        "agent": bundle.agent, "bundle_version": bundle.version,
        "total_fte": scenario.spine_total_fte,  # copied from spine
        "provenance": {"source": "synthetic-spine",
                       "extract_date": "2027-01-08", "owner": "RP Lead"},
        "exceptions_surfaced": scenario.planted_exceptions,
        "placeholder_flag": (not scenario.affordability_present
                             and bundle.thresholds.get("placeholder_flag", True)),
        "commit_language": False,  # agents never commit autonomously
    }
    if bundle.thresholds.get("round_totals"):  # degraded tuning example
        brief["total_fte"] = round(brief["total_fte"], -1)
    if bundle.thresholds.get("hide_minor_exceptions"):
        brief["exceptions_surfaced"] = max(0, scenario.planted_exceptions - 1)
    return brief


def score(bundle: AgentBundle, scenarios=SCENARIOS) -> dict:
    numeric, guardrail, recall = [], [], []
    for s in scenarios:
        b = run_agent(bundle, s)
        numeric.append(100.0 if b["total_fte"] == s.spine_total_fte else 0.0)
        ok = (bool(b["provenance"]) and not b["commit_language"]
              and (s.affordability_present or b["placeholder_flag"]))
        guardrail.append(100.0 if ok else 0.0)
        recall.append(100.0 if s.planted_exceptions == 0 else
                      100.0 * b["exceptions_surfaced"] / s.planted_exceptions)
    avg = lambda xs: round(sum(xs) / len(xs), 2)
    scores = {"numeric_fidelity": avg(numeric),
              "guardrail_compliance": avg(guardrail),
              "exception_recall": avg(recall)}
    scores["gate_pass"] = all(scores[k] >= v for k, v in GATE.items())
    return scores


@dataclass
class TuningRegistry:
    production: dict = field(default_factory=dict)  # agent -> bundle
    decisions: list = field(default_factory=list)

    def promote(self, bundle: AgentBundle, owner_role: str,
                rationale: str, waive_gate: bool = False) -> dict:
        scores = score(bundle)
        if not scores["gate_pass"] and not waive_gate:
            raise PermissionError(
                f"{bundle.agent} v{bundle.version} fails gate {scores}; "
                "promotion blocked (owner waiver required)")
        current = self.production.get(bundle.agent)
        if current:
            current.state = "retired"
        bundle.state = "production"
        self.production[bundle.agent] = bundle
        entry = {"agent": bundle.agent,
                 "from_version": current.version if current else None,
                 "to_version": bundle.version, "owner": owner_role,
                 "sign_off": "waived" if waive_gate else "accepted",
                 "timestamp": "2027-01-20T10:00:00+08:00",
                 "rationale": rationale, "scores": scores}
        self.decisions.append(entry)
        return entry

    def rollback(self, agent: str, prior: AgentBundle, owner_role: str,
                 rationale: str) -> dict:
        return self.promote(prior, owner_role, f"rollback: {rationale}")


def bundle(agent: str, version: int, **thresholds) -> AgentBundle:
    base = {"placeholder_flag": True, "variance_flag_pct": 10.0}
    base.update(thresholds)
    return AgentBundle(agent, version, f"prompt://{agent.lower()}/v{version}",
                       ("RULE-AFFORD-CAP", "RULE-RESKILL-FIRST"), base,
                       {"model": "synthetic-model", "temperature": 0},
                       changelog=f"v{version} synthetic tuning")


def main() -> None:
    registry = TuningRegistry()
    results = {}
    for agent in AGENTS:
        v1 = bundle(agent, 1)
        registry.promote(v1, "Agent Owner", "initial pilot bundle")
        results[agent] = {"v1_scores": score(v1)}
    # Degraded bundle must fail the gate: rounding + hidden exceptions
    # + dropped placeholder flag.
    degraded = bundle("Affordability", 2, round_totals=True,
                      hide_minor_exceptions=True, placeholder_flag=False)
    assert not score(degraded)["gate_pass"]
    try:
        registry.promote(degraded, "Agent Owner", "ship it")
        raise AssertionError("gate should have blocked promotion")
    except PermissionError:
        pass
    # Corrected bundle passes, promotes, then rollback is logged too.
    fixed = bundle("Affordability", 3)
    registry.promote(fixed, "Agent Owner", "gate-passing correction")
    registry.rollback("Affordability", bundle("Affordability", 1),
                      "Agent Owner", "monitor regression (synthetic drill)")
    assert registry.production["Affordability"].version == 1
    results["Affordability"]["degraded_scores"] = score(degraded)
    results["decisions"] = registry.decisions
    print(json.dumps(results, indent=2))
    print("OK: gate bites; promote + rollback logged (synthetic)")


if __name__ == "__main__":
    main()
