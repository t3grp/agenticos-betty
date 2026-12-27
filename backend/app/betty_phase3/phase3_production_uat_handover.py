"""Betty Phase 3 production UAT & handover. Synthetic only, stdlib only.

Registers UAT-01..UAT-09, entry criteria, the three reconciliations and the
handover pack from betty-docs/phase3/phase3-production-uat-handover.md, and
evaluates the MVP exit gate. PASS requires evidence (or signed accepted
risk), explained reconciliations, a passed security gate and an accepted
handover pack -- otherwise HOLD with named blockers, never silent go-live.
Agents draft; role owners sign off. No network/secrets/real data.
"""

import json
import logging
from dataclasses import asdict, dataclass, field

logger = logging.getLogger(__name__)

RECONCILIATION_NAMES = ("revenue_to_atp", "ambition_to_rp_line", "skill_demand_to_rp_line")
HANDOVER_ITEMS = (
    "runbook",
    "mapping_ownership_versioning",
    "access_list_by_role",
    "findings_exception_registers",
    "known_limitations",
    "support_escalation_by_role",
    "training_walkthrough",
    "vault_credential_references",
)
ENTRY_CRITERIA = (
    "security_gate_passed",
    "synthetic_harness_green",
    "extracts_landed_validated",
    "join_key_decided",
    "mapping_tables_v1",
    "signoff_owners_and_sla_named",
)


@dataclass
class UatCase:
    case_id: str
    title: str
    passed: bool | None = None
    accepted_risk_signed: bool = False
    evidence: str = ""
    owner_role: str = "TP&O"
    accepted_risk_signer_role: str = ""

    def validate(self) -> list[str]:
        errors = []
        if not self.case_id.startswith("UAT-"):
            errors.append(f"{self.case_id}: malformed case id")
        if self.passed and not self.evidence.strip():
            errors.append(f"{self.case_id}: passed without evidence")
        if self.accepted_risk_signed and not self.accepted_risk_signer_role.strip():
            errors.append(f"{self.case_id}: accepted risk without signer role")
        if self.passed and self.accepted_risk_signed:
            errors.append(f"{self.case_id}: both passed and accepted-risk; pick one")
        return errors

    @property
    def satisfied(self) -> bool:
        return bool(
            (self.passed and self.evidence.strip())
            or (self.accepted_risk_signed and self.accepted_risk_signer_role.strip())
        )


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
    exceptions: list[str] = field(default_factory=list)
    explained: bool = False

    def __post_init__(self) -> None:
        if self.name not in RECONCILIATION_NAMES:
            raise ValueError(f"unknown reconciliation {self.name!r}")
        for v in (self.matched_total, self.unmatched_total):
            if isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0:
                raise ValueError("reconciliation totals must be numbers >= 0")
        if not self.owner_role.strip():
            raise ValueError("reconciliation needs an owner role")

    @property
    def variance_pct(self) -> float:
        total = self.matched_total + self.unmatched_total
        return round(100.0 * self.unmatched_total / total, 2) if total else 0.0

    def within(self, threshold_pct: float) -> bool:
        return self.variance_pct <= threshold_pct or (self.explained and bool(self.exceptions))


def reconcile(
    name: str,
    left: dict[str, float],
    right: dict[str, float],
    owner_role: str,
    tolerance: float = 0.0,
) -> Reconciliation:
    """Deterministic key-by-key reconciliation of two synthetic totals maps.

    Matched = keys present on both sides within tolerance (counted at the
    left value); unmatched = one-sided keys plus out-of-tolerance deltas.
    """
    if tolerance < 0:
        raise ValueError("tolerance must be >= 0")
    matched = unmatched = 0.0
    exceptions: list[str] = []
    for key in sorted(set(left) | set(right)):
        a, b = left.get(key), right.get(key)
        for v in (a, b):
            if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0):
                raise ValueError(f"{name}:{key} values must be numbers >= 0")
        if a is not None and b is not None and abs(a - b) <= tolerance:
            matched += a
        elif a is not None and b is not None:
            matched += min(a, b)
            unmatched += abs(a - b)
            exceptions.append(f"{key}: left {a} vs right {b}")
        else:
            present = a if a is not None else b
            unmatched += present if present is not None else 0.0
            exceptions.append(f"{key}: present on one side only")
    return Reconciliation(name, round(matched, 6), round(unmatched, 6), owner_role, exceptions)


def rollback_reproduces(prior_totals: dict, restored_totals: dict) -> bool:
    """UAT-08: exact reproduction, key set and values (no silent drift)."""
    return prior_totals == restored_totals and bool(prior_totals)


def handover_status(pack: dict[str, bool], accepted_by_owner_roles: bool) -> dict:
    unknown = sorted(set(pack) - set(HANDOVER_ITEMS))
    if unknown:
        raise ValueError(f"unknown handover items {unknown}")
    missing = [i for i in HANDOVER_ITEMS if not pack.get(i)]
    return {
        "complete": not missing and accepted_by_owner_roles,
        "missing": missing,
        "accepted_by_owner_roles": accepted_by_owner_roles,
    }


def entry_status(criteria: dict[str, bool]) -> dict:
    unknown = sorted(set(criteria) - set(ENTRY_CRITERIA))
    if unknown:
        raise ValueError(f"unknown entry criteria {unknown}")
    missing = [c for c in ENTRY_CRITERIA if not criteria.get(c)]
    return {"ready": not missing, "missing": missing}


def exit_gate(
    cases: list[UatCase],
    security_gate: str,
    recs: list[Reconciliation],
    variance_threshold_pct: float = 5.0,
    handover: dict | None = None,
    entry: dict | None = None,
) -> dict:
    if variance_threshold_pct < 0:
        raise ValueError("variance_threshold_pct must be >= 0")
    ids = [c.case_id for c in cases]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate UAT case ids")
    missing_cases = [c.case_id for c in UAT_CASES if c.case_id not in ids]
    validation_errors = [e for c in cases for e in c.validate()]
    blockers = [c.case_id for c in cases if not c.satisfied] + missing_cases
    if security_gate != "PASS":
        blockers.append("security-review")
    rec_names = {r.name for r in recs}
    missing_recs = [n for n in RECONCILIATION_NAMES if n not in rec_names]
    drift = [r.name for r in recs if not r.within(variance_threshold_pct)]
    if handover is not None and not handover.get("complete"):
        blockers.append("handover-pack")
    if entry is not None and not entry.get("ready"):
        blockers.append("entry-criteria")
    ok = not (blockers or drift or missing_recs or validation_errors)
    return {
        "gate": "PASS" if ok else "HOLD",
        "uat_blockers": blockers,
        "reconciliation_drift": drift,
        "missing_reconciliations": missing_recs,
        "validation_errors": validation_errors,
        "handover": handover,
        "entry": entry,
        "reconciliations": [{**asdict(r), "variance_pct": r.variance_pct} for r in recs],
    }


def synthetic_reconciliations() -> list[Reconciliation]:
    return [
        reconcile(
            "revenue_to_atp",
            {"SAP": 600.0, "Oracle": 380.0},
            {"SAP": 600.0, "Oracle": 400.0},
            "TSC/Finance",
        ),
        reconcile(
            "ambition_to_rp_line",
            {"SAP": 260.0, "Oracle": 200.0},
            {"SAP": 300.0, "Oracle": 200.0},
            "CG Lead",
        ),
        reconcile("skill_demand_to_rp_line", {"SK-01": 300.0}, {"SK-01": 300.0}, "TP&O"),
    ]


def synthetic_pass() -> dict:
    cases = [
        UatCase(c.case_id, c.title, passed=True, evidence=f"synthetic evidence for {c.case_id}")
        for c in UAT_CASES
    ]
    recs = synthetic_reconciliations()
    for r in recs:  # drift explained with exception list, owner role named
        if r.exceptions:
            r.explained = True
    return exit_gate(
        cases,
        "PASS",
        recs,
        handover=handover_status(dict.fromkeys(HANDOVER_ITEMS, True), True),
        entry=entry_status(dict.fromkeys(ENTRY_CRITERIA, True)),
    )


def self_check() -> dict:
    passed = synthetic_pass()
    assert passed["gate"] == "PASS", passed
    # HOLD paths: unrun case, failed security, unexplained drift, no evidence.
    hold = exit_gate(
        [UatCase(c.case_id, c.title) for c in UAT_CASES], "HOLD", synthetic_reconciliations()
    )
    assert hold["gate"] == "HOLD" and "security-review" in hold["uat_blockers"]
    assert "ambition_to_rp_line" in hold["reconciliation_drift"]  # 8% > 5%
    no_evidence = exit_gate(
        [UatCase(c.case_id, c.title, passed=True) for c in UAT_CASES],
        "PASS",
        synthetic_reconciliations(),
    )
    assert no_evidence["gate"] == "HOLD" and no_evidence["validation_errors"]
    assert rollback_reproduces({"SAP": 10.0}, {"SAP": 10.0})
    assert not rollback_reproduces({"SAP": 10.0}, {"SAP": 10.5})
    assert not rollback_reproduces({}, {})
    risk = UatCase(
        "UAT-09", "decision", accepted_risk_signed=True, accepted_risk_signer_role="TP&O"
    )
    assert risk.satisfied
    return {
        "synthetic_pass_gate": passed["gate"],
        "synthetic_hold_gate": hold["gate"],
        "hold_blockers": hold["uat_blockers"],
        "hold_drift": hold["reconciliation_drift"],
        "reconciliations": passed["reconciliations"],
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logger.info("%s", json.dumps(self_check(), indent=2))
