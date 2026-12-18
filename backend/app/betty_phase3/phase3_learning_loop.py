#!/usr/bin/env python3
"""Betty Phase 3: learning loop (implemented).

Synthetic data only; safe for a public repo. Stdlib only, deterministic.
Run: python3 phase3_learning_loop.py

Forecast-vs-actual scoring -> deterministic attribution -> typed
improvement proposals -> owner approval (append-only decision log) ->
versioned apply -> next-cycle verification. Nothing self-modifies;
proposals never auto-apply and owners sign off every change.
"""

import json
import logging
import re
from dataclasses import asdict, dataclass, field

logger = logging.getLogger(__name__)

ATTRIBUTIONS = (
    "demand_change",
    "supply_shortfall",
    "mapping_error",
    "stale_extract",
    "rule_misfire",
    "external",
)
PROPOSAL_KINDS = ("mapping", "rule", "extract", "agent")
KIND_OWNERS = {
    "mapping": "TP&O Owner",
    "rule": "Rule Owner",
    "extract": "Extract Owner",
    "agent": "Agent Owner",
}
CYCLE_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
MATERIAL_PCT = 10.0  # workshop to confirm


@dataclass
class Outcome:
    spine_ref: str  # rp/skill/month
    cycle: str
    forecast_fte: float
    actual_fte: float
    attribution: str = "unattributed"
    placeholder_affordability: bool = False
    source: str = "synthetic-spine"
    owner_role: str = "RP Lead"

    def __post_init__(self):
        if not CYCLE_RE.match(self.cycle or ""):
            raise ValueError(f"invalid cycle {self.cycle!r}")
        if self.forecast_fte < 0 or self.actual_fte < 0:
            raise ValueError("forecast/actual FTE must be non-negative")
        if self.attribution not in (*ATTRIBUTIONS, "unattributed"):
            raise ValueError(f"unknown attribution {self.attribution!r}")

    @property
    def signed_error(self) -> float:
        return round(self.actual_fte - self.forecast_fte, 2)

    @property
    def abs_pct_error(self) -> float:
        if self.forecast_fte == 0:  # undefined base: material iff actual > 0
            return 100.0 if self.actual_fte else 0.0
        return round(100.0 * abs(self.signed_error) / self.forecast_fte, 2)

    @property
    def material(self) -> bool:
        return self.abs_pct_error > MATERIAL_PCT


def classify(
    outcome: Outcome,
    *,
    unmatched_join=False,
    extract_stale=False,
    rule_fired=False,
    demand_signal_changed=False,
) -> str:
    """Deterministic agent-drafted attribution; owner confirms via proposal flow."""
    if not outcome.material:
        return outcome.attribution if outcome.attribution != "unattributed" else "external"
    if unmatched_join:
        return "mapping_error"
    if extract_stale:
        return "stale_extract"
    if rule_fired:
        return "rule_misfire"
    if demand_signal_changed:
        return "demand_change"
    return "supply_shortfall" if outcome.signed_error < 0 else "demand_change"


@dataclass
class Proposal:
    proposal_id: str
    kind: str
    target_ref: str
    change: str
    evidence: str
    owner_role: str
    state: str = "proposed"  # proposed | accepted | rejected
    rationale: str = ""
    effective_cycle: str = ""
    verified_effect: str = "pending"
    applied_version: int | None = None

    def __post_init__(self):
        if self.kind not in PROPOSAL_KINDS:
            raise ValueError(f"unknown proposal kind {self.kind!r}")
        if not self.change.strip() or not self.evidence.strip():
            raise ValueError("proposal needs change and evidence")


@dataclass
class MetricSnapshot:
    rp: str
    cycle: str
    metric: str
    value: float | None
    n: int  # counts alongside rates: pilot is two RPs, never extrapolate
    source: str
    owner_role: str


@dataclass
class LearningLoop:
    decisions: list = field(default_factory=list)  # append-only
    proposals: list = field(default_factory=list)
    versions: dict = field(default_factory=lambda: dict.fromkeys(PROPOSAL_KINDS, 1))

    def score(self, outcomes, rp="ALL", cycle="") -> dict:
        """MAPE over learnable outcomes; placeholder cycles excluded, not learned from."""
        learnable = [o for o in outcomes if not o.placeholder_affordability]
        mape = (
            round(sum(o.abs_pct_error for o in learnable) / len(learnable), 2)
            if learnable
            else None
        )
        snap = MetricSnapshot(
            rp,
            cycle or (outcomes[0].cycle if outcomes else ""),
            "forecast_mape_pct",
            mape,
            len(learnable),
            "synthetic-spine",
            "RP Lead",
        )
        return {
            "n": len(learnable),
            "excluded_placeholder": len(outcomes) - len(learnable),
            "forecast_mape_pct": mape,
            "material_misses": sum(1 for o in learnable if o.material),
            "small_sample": len(learnable) < 10,
            "snapshot": asdict(snap),
        }

    @staticmethod
    def metrics(
        *,
        unmatched_fte,
        total_fte,
        exceptions,
        prior_causes,
        decisions_due,
        decisions_realised,
        brief_sections,
        brief_amendments,
        proposals,
    ) -> dict:
        """Spec §5 metrics; every rate ships with its count."""

        def rate(num, den):
            return round(100.0 * num / den, 2) if den else None

        verified = [
            p
            for p in proposals
            if p.state == "accepted" and p.verified_effect.startswith("effective")
        ]
        accepted = [p for p in proposals if p.state == "accepted"]
        return {
            "unmatched_join_pct": {"value": rate(unmatched_fte, total_fte), "n": total_fte},
            "exception_recurrence": {
                "value": sum(1 for e in exceptions if e in prior_causes),
                "n": len(exceptions),
            },
            "decision_hit_rate_pct": {
                "value": rate(decisions_realised, decisions_due),
                "n": decisions_due,
            },
            "brief_correction_rate": {
                "value": rate(brief_amendments, brief_sections),
                "n": brief_sections,
            },
            "proposal_yield_pct": {"value": rate(len(verified), len(accepted)), "n": len(accepted)},
        }

    def propose_from(self, outcomes, unmatched_aliases=(), stale_extracts=()):
        """Typed, owned proposals from exception/outcome history. Deduped."""
        seen = {(p.kind, p.target_ref) for p in self.proposals}
        new = []

        def add(kind, target, change, evidence):
            if (kind, target) in seen:
                return
            seen.add((kind, target))
            p = Proposal(
                f"PROP-{kind.upper()}-{len(self.proposals) + len(new) + 1}",
                kind,
                target,
                change,
                evidence,
                KIND_OWNERS[kind],
            )
            new.append(p)

        for alias in unmatched_aliases:
            add(
                "mapping",
                alias,
                f"add canonical alias for {alias}",
                "unmatched in prior cycle exception queue",
            )
        for extract in stale_extracts:
            add(
                "extract",
                extract,
                "tighten extract cadence/validation",
                "stale extract quarantined in prior cycle",
            )
        for o in outcomes:
            if o.placeholder_affordability:
                continue  # never learn from placeholder affordability
            if o.attribution == "rule_misfire" and o.material:
                add(
                    "rule",
                    o.spine_ref,
                    "review convergence threshold for this skill",
                    f"abs error {o.abs_pct_error}% attributed rule_misfire",
                )
            elif o.attribution == "mapping_error" and o.material:
                add(
                    "mapping",
                    o.spine_ref,
                    "review canonical mapping for this line",
                    f"abs error {o.abs_pct_error}% attributed mapping_error",
                )
        self.proposals.extend(new)
        return new

    def decide(
        self, proposal, accept, rationale, effective_cycle="", timestamp="2027-02-15T10:00:00+08:00"
    ) -> Proposal:
        if proposal.state != "proposed":
            raise ValueError(f"proposal already decided ({proposal.state})")
        if not rationale.strip():
            raise ValueError("rationale required; rejected proposals stay on record")
        if accept and not CYCLE_RE.match(effective_cycle or ""):
            raise ValueError("accepted proposal needs effective_cycle YYYY-MM")
        proposal.state = "accepted" if accept else "rejected"
        proposal.rationale = rationale
        if accept:  # versioned apply; prior cycles keep their version
            proposal.effective_cycle = effective_cycle
            self.versions[proposal.kind] += 1
            proposal.applied_version = self.versions[proposal.kind]
        self.decisions.append(
            {
                "decision_id": f"DEC-{proposal.proposal_id}",
                "spine_ref": proposal.target_ref,
                "owner": proposal.owner_role,
                "sign_off": proposal.state,
                "timestamp": timestamp,
                "rationale": rationale,
                "effective_cycle": proposal.effective_cycle,
                "applied_version": proposal.applied_version,
            }
        )
        return proposal

    def verify(self, proposal, before_pct, after_pct) -> str:
        if proposal.state != "accepted":
            raise ValueError("only accepted proposals can be verified")
        if before_pct < 0 or after_pct < 0:
            raise ValueError("percentages must be non-negative")
        proposal.verified_effect = (
            f"effective: {before_pct}% -> {after_pct}%"
            if after_pct < before_pct
            else f"NOT effective: {before_pct}% -> {after_pct}% - flag rollback"
        )
        self.decisions.append(
            {
                "decision_id": f"DEC-{proposal.proposal_id}-VERIFY",
                "spine_ref": proposal.target_ref,
                "owner": proposal.owner_role,
                "sign_off": "verified",
                "timestamp": "2027-03-15T10:00:00+08:00",
                "rationale": proposal.verified_effect,
                "effective_cycle": proposal.effective_cycle,
                "applied_version": proposal.applied_version,
            }
        )
        return proposal.verified_effect


def _self_checks() -> dict:
    loop = LearningLoop()
    outcomes = [  # cycle 2027-02 actuals vs prior forecasts (synthetic, planted misses)
        Outcome("SAP/SKILL-SYN-CORE/2027-02", "2027-02", 38.0, 36.0, "supply_shortfall"),
        Outcome("SAP/SKILL-SYN-DATA/2027-02", "2027-02", 24.0, 19.0, "rule_misfire"),
        Outcome("Oracle/SKILL-SYN-CORE/2027-02", "2027-02", 30.0, 30.0, "demand_change"),
        Outcome(
            "Oracle/AFFORDABILITY/2027-02",
            "2027-02",
            10.0,
            4.0,
            "external",
            placeholder_affordability=True,
        ),
    ]
    metrics = loop.score(outcomes)
    assert metrics["excluded_placeholder"] == 1 and metrics["n"] == 3
    assert metrics["small_sample"] and metrics["snapshot"]["n"] == 3
    # Deterministic attribution of a planted mapping miss.
    planted = Outcome("SAP/SKILL-SYN-UNKNOWN/2027-02", "2027-02", 10.0, 0.0)
    assert classify(planted, unmatched_join=True) == "mapping_error"
    assert classify(outcomes[1], rule_fired=True) == "rule_misfire"

    proposals = loop.propose_from(outcomes, ["SKILL-SYN-UNKNOWN"])
    assert {p.kind for p in proposals} == {"mapping", "rule"}
    assert loop.propose_from(outcomes, ["SKILL-SYN-UNKNOWN"]) == []  # dedupe
    before = dict(loop.versions)
    loop.decide(proposals[0], True, "alias confirmed by TP&O", "2027-03")
    loop.decide(proposals[1], False, "one cycle is not enough evidence")
    assert loop.versions["mapping"] == before["mapping"] + 1
    assert loop.versions["rule"] == before["rule"]  # rejected: no version bump
    try:
        loop.decide(proposals[0], True, "again", "2027-04")
        raise AssertionError("double-decide must fail")
    except ValueError:
        pass
    effect = loop.verify(proposals[0], before_pct=13.33, after_pct=0.0)
    assert effect.startswith("effective")
    # Non-effect is reported, not hidden.
    p2 = loop.propose_from([], [], stale_extracts=["synthetic-atp"])[0]
    loop.decide(p2, True, "cadence fix", "2027-03")
    assert loop.verify(p2, 5.0, 5.0).startswith("NOT effective")
    # No state change without a decision-log entry.
    assert len(loop.decisions) == 5
    extra = LearningLoop.metrics(
        unmatched_fte=10,
        total_fte=75,
        exceptions=["mapping_error", "stale"],
        prior_causes={"mapping_error"},
        decisions_due=4,
        decisions_realised=3,
        brief_sections=6,
        brief_amendments=2,
        proposals=loop.proposals,
    )
    assert extra["decision_hit_rate_pct"] == {"value": 75.0, "n": 4}
    assert extra["exception_recurrence"]["value"] == 1
    return {
        "metrics": metrics,
        "extra_metrics": extra,
        "outcomes": [
            {**asdict(o), "signed_error": o.signed_error, "abs_pct_error": o.abs_pct_error}
            for o in outcomes
        ],
        "proposals": [asdict(p) for p in loop.proposals],
        "versions": loop.versions,
        "decisions": loop.decisions,
    }


def main() -> None:
    logger.info("%s", json.dumps(_self_checks(), indent=2))
    logger.info("OK: score -> attribute -> propose -> approve -> verify (synthetic)")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
