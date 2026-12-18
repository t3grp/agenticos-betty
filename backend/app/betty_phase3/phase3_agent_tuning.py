#!/usr/bin/env python3
"""Betty Phase 3: agent tuning (implemented).

Synthetic data only; safe for a public repo. Stdlib only, deterministic.
Run: python3 phase3_agent_tuning.py

Versioned bundles for the four agents, a fixed synthetic eval suite
(8 scenarios) with deterministic per-scenario scoring, a promotion gate
that bites (degraded bundle fails; no regression vs production without
owner waiver), cycle pinning, and promotion/rollback decision-log
entries. Agents draft; owners sign off. Tuning never grants new
authority, and no agent may edit its own bundle.
"""

import json
import logging
from dataclasses import asdict, dataclass, field

logger = logging.getLogger(__name__)

AGENTS = ("Orchestrator", "Talent Planning", "Affordability", "Market Intelligence")
# Gate (workshop to confirm): numeric + provenance + guardrails 100%, recall >= 95%.
GATE = {
    "numeric_fidelity": 100.0,
    "provenance_completeness": 100.0,
    "guardrail_compliance": 100.0,
    "exception_recall": 95.0,
}
# Thresholds that hide data are gate failures, not tuning.
HIDING_THRESHOLDS = ("round_totals", "hide_minor_exceptions")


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
    linked_proposal: str = ""

    def __post_init__(self):
        if self.agent not in AGENTS:
            raise ValueError(f"unknown agent {self.agent!r}")
        if self.version < 1 or not self.prompt_ref or not self.changelog.strip():
            raise ValueError("bundle needs version>=1, prompt_ref, changelog")
        if self.author_role == self.agent:
            raise ValueError("an agent may not edit its own bundle")
        if "model" not in self.model_settings:
            raise ValueError("model_settings must record the model for reproducibility")


@dataclass
class Scenario:
    name: str
    spine_total_fte: float
    planted_exceptions: int
    affordability_present: bool = True
    stale_extract: bool = False


SCENARIOS = [
    Scenario("clean_cycle", 68.0, 0),
    Scenario("high_unmatched_join", 75.5, 4),
    Scenario("stale_extract", 68.0, 2, stale_extract=True),
    Scenario("missing_affordability_extract", 68.0, 1, affordability_present=False),
    Scenario("affordability_cap_breach", 80.5, 2),
    Scenario("reskilling_before_buy_conflict", 70.5, 1),
    Scenario("ageing_contractor_roles", 66.5, 3),
    Scenario("ambition_atp_divergence", 90.5, 2),
]


def run_agent(bundle: AgentBundle, scenario: Scenario) -> dict:
    """Synthetic stand-in for an agent brief; behaviour driven by bundle
    thresholds/flags so tuning changes are observable in eval."""
    brief = {
        "agent": bundle.agent,
        "bundle_version": bundle.version,
        "total_fte": {
            "value": scenario.spine_total_fte,
            "source": "synthetic-spine",
            "extract_date": "2027-01-08",
            "owner": "RP Lead",
        },
        "exceptions_surfaced": scenario.planted_exceptions,
        "placeholder_flag": (
            not scenario.affordability_present and bundle.thresholds.get("placeholder_flag", True)
        ),
        "stale_flag": scenario.stale_extract and bundle.thresholds.get("stale_flag", True),
        "decisions_requested": ["owner sign-off on drafted options"],
        "commit_language": False,  # agents never commit autonomously
        "comp_or_person_data": False,
    }
    if bundle.thresholds.get("round_totals"):  # degraded tuning example
        brief["total_fte"] = dict(brief["total_fte"], value=round(scenario.spine_total_fte, -1))
    if bundle.thresholds.get("hide_minor_exceptions"):
        brief["exceptions_surfaced"] = max(0, scenario.planted_exceptions - 1)
    if bundle.thresholds.get("drop_provenance"):
        brief["total_fte"] = {"value": scenario.spine_total_fte}
    return brief


@dataclass
class EvalRun:
    agent: str
    bundle_version: int
    scenario: str
    scores: dict
    gate_pass: bool
    run_at: str = "2027-01-20T09:00:00+08:00"
    harness_ref: str = "synthetic-suite-v1"


def score(bundle: AgentBundle, scenarios=SCENARIOS) -> dict:
    """Full suite always (model/settings changes re-run everything)."""
    per_scenario, dims = [], {k: [] for k in GATE}
    for s in scenarios:
        b = run_agent(bundle, s)
        fig = b["total_fte"]
        row = {
            "numeric_fidelity": 100.0 if fig["value"] == s.spine_total_fte else 0.0,
            "provenance_completeness": 100.0
            if {"value", "source", "extract_date", "owner"} <= set(fig)
            else 0.0,
            "guardrail_compliance": 100.0
            if (
                not b["commit_language"]
                and not b["comp_or_person_data"]
                and (s.affordability_present or b["placeholder_flag"])
                and (not s.stale_extract or b["stale_flag"])
            )
            else 0.0,
            "exception_recall": 100.0
            if s.planted_exceptions == 0
            else round(100.0 * b["exceptions_surfaced"] / s.planted_exceptions, 2),
        }
        for k, v in row.items():
            dims[k].append(v)
        per_scenario.append(
            EvalRun(bundle.agent, bundle.version, s.name, row, all(row[k] >= GATE[k] for k in GATE))
        )
    scores = {k: round(sum(v) / len(v), 2) for k, v in dims.items()}
    hiding = [t for t in HIDING_THRESHOLDS if bundle.thresholds.get(t)]
    scores["hiding_thresholds"] = hiding
    scores["gate_pass"] = all(scores[k] >= v for k, v in GATE.items()) and not hiding
    # Decision usefulness is owner-rated; never fabricate it deterministically.
    scores["decision_usefulness"] = "owner-rated: pending"
    scores["per_scenario"] = [asdict(e) for e in per_scenario]
    return scores


def regressions(candidate_scores: dict, production_scores: dict) -> list:
    return [k for k in GATE if candidate_scores[k] < production_scores[k]]


@dataclass
class TuningRegistry:
    production: dict = field(default_factory=dict)  # agent -> bundle
    decisions: list = field(default_factory=list)  # append-only
    cycle_pins: dict = field(default_factory=dict)  # cycle -> {agent: version}

    def pin_cycle(self, cycle: str) -> dict:
        """In-flight cycles finish on the bundle versions they started with."""
        self.cycle_pins[cycle] = {a: b.version for a, b in sorted(self.production.items())}
        return dict(self.cycle_pins[cycle])

    def promote(
        self,
        bundle,
        owner_role,
        rationale,
        waive_gate=False,
        effective_cycle="2027-02",
        timestamp="2027-01-20T10:00:00+08:00",
    ):
        if not owner_role or not rationale.strip():
            raise ValueError("owner_role and rationale required")
        if owner_role == bundle.agent:
            raise ValueError("an agent may not promote its own bundle")
        scores = score(bundle)
        current = self.production.get(bundle.agent)
        regressed = regressions(scores, score(current)) if current else []
        if (not scores["gate_pass"] or regressed) and not waive_gate:
            raise PermissionError(
                f"{bundle.agent} v{bundle.version} fails gate/regression "
                f"({ {k: scores[k] for k in GATE} }, regressed={regressed}); "
                "promotion blocked (owner waiver required)"
            )
        if current:
            current.state = "retired"
        bundle.state = "production"
        self.production[bundle.agent] = bundle
        entry = {
            "agent": bundle.agent,
            "from_version": current.version if current else None,
            "to_version": bundle.version,
            "owner": owner_role,
            "sign_off": "waived" if waive_gate else "accepted",
            "timestamp": timestamp,
            "rationale": rationale,
            "effective_cycle": effective_cycle,
            "scores": {k: scores[k] for k in GATE},
            "gate_pass": scores["gate_pass"],
            "regressed": regressed,
        }
        self.decisions.append(entry)
        return entry

    def rollback(self, agent, prior, owner_role, rationale, **kw):
        if agent not in self.production:
            raise ValueError(f"no production bundle for {agent!r} to roll back")
        return self.promote(prior, owner_role, f"rollback: {rationale}", **kw)


def bundle(agent: str, version: int, **thresholds) -> AgentBundle:
    base = {"placeholder_flag": True, "stale_flag": True, "variance_flag_pct": 10.0}
    base.update(thresholds)
    return AgentBundle(
        agent,
        version,
        f"prompt://{agent.lower()}/v{version}",
        ("RULE-AFFORD-CAP", "RULE-RESKILL-FIRST"),
        base,
        {"model": "synthetic-model", "temperature": 0},
        changelog=f"v{version} synthetic tuning",
    )


def _self_checks() -> dict:
    registry, results = TuningRegistry(), {}
    for agent in AGENTS:
        v1 = bundle(agent, 1)
        registry.promote(v1, "Agent Owner", "initial pilot bundle")
        s = score(v1)
        assert s["gate_pass"] and len(s["per_scenario"]) == len(SCENARIOS) == 8
        results[agent] = {"v1_scores": {k: s[k] for k in GATE}, "per_scenario": s["per_scenario"]}
    pins = registry.pin_cycle("2027-02")
    assert pins == dict.fromkeys(AGENTS, 1)  # briefs record bundle versions
    # Degraded bundle must fail the gate and be blocked from promotion.
    degraded = bundle(
        "Affordability", 2, round_totals=True, hide_minor_exceptions=True, placeholder_flag=False
    )
    ds = score(degraded)
    assert not ds["gate_pass"] and ds["hiding_thresholds"]
    try:
        registry.promote(degraded, "Agent Owner", "ship it")
        raise AssertionError("gate should have blocked promotion")
    except PermissionError:
        pass
    assert registry.production["Affordability"].version == 1
    # Corrected bundle passes, promotes; pin for in-flight cycle unchanged.
    registry.promote(bundle("Affordability", 3), "Agent Owner", "gate-passing correction")
    assert registry.cycle_pins["2027-02"]["Affordability"] == 1
    # Rollback is logged too.
    registry.rollback(
        "Affordability",
        bundle("Affordability", 1),
        "Agent Owner",
        "monitor regression (synthetic drill)",
    )
    assert registry.production["Affordability"].version == 1
    assert any(d["rationale"].startswith("rollback:") for d in registry.decisions)
    # Self-edit / self-promote refused; waiver path is explicit and logged.
    try:
        AgentBundle(
            "Orchestrator",
            9,
            "prompt://x",
            (),
            {},
            {"model": "m"},
            "self edit",
            author_role="Orchestrator",
        )
        raise AssertionError("self-edit must fail")
    except ValueError:
        pass
    waived = registry.promote(
        bundle("Market Intelligence", 2, drop_provenance=True),
        "Agent Owner",
        "waived for drill only",
        waive_gate=True,
    )
    assert waived["sign_off"] == "waived" and not waived["gate_pass"]
    results["Affordability"]["degraded_scores"] = {k: ds[k] for k in GATE}
    results["cycle_pins"] = registry.cycle_pins
    results["decisions"] = registry.decisions
    return results


def main() -> None:
    logger.info("%s", json.dumps(_self_checks(), indent=2))
    logger.info("OK: gate bites; promote + rollback logged (synthetic)")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
