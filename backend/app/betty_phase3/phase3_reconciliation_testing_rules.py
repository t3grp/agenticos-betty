#!/usr/bin/env python3
"""Betty Phase 3: reconciliation, testing & rules (implemented).

Synthetic data only (planted defects, fictional accounts/skills);
safe for a public repo. Stdlib only, deterministic.
Run: python3 phase3_reconciliation_testing_rules.py

Extract validation (reject file vs quarantine row, never silent drops),
the three reconciliations over the composite join key (variance never
netted across RPs/skills), a versioned rule registry with synthetic
pass/fail cases per pilot RP, and a planted-defect manifest oracle.
Agents draft/explain; named owners sign off. No autonomous commits.
"""

import hashlib
import json
import logging
import re
from dataclasses import asdict, dataclass, field

logger = logging.getLogger(__name__)

PILOT_RPS = {"SAP", "Oracle"}
UNMATCHED_GATE_PCT = 5.0  # workshop to confirm
VARIANCE_GATE_PCT = 10.0  # workshop to confirm
STALE_DAYS = 35
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
FORBIDDEN_COLUMNS = {"payroll", "compensation", "salary", "comp"}


def spine_line_id(kind: str, rp: str, skill_id: str, month: str, account_id="") -> str:
    """Option B surrogate stored from day one alongside Option A key."""
    raw = f"{kind}|{rp}|{skill_id}|{month}|{account_id}"
    return "SPINE-" + hashlib.sha256(raw.encode()).hexdigest()[:12]


def row_hash(row: dict) -> str:
    canonical = json.dumps(row, sort_keys=True, default=str)
    return hashlib.sha256(canonical.encode()).hexdigest()[:16]


@dataclass
class QuarantineRow:
    extract: str
    row_ref: str
    reason: str
    owner_role: str = "TP&O Owner"
    state: str = "open"
    row_hash: str = ""


@dataclass
class LoadReport:
    extract: str
    source_file: str = "betty_synthetic_20270108.csv"
    rows_received: int = 0
    accepted: list = field(default_factory=list)
    quarantined: list = field(default_factory=list)  # QuarantineRow
    loaded_at: str = "2027-01-08T09:00:00+08:00"

    @property
    def unmatched_join_pct(self) -> float:
        total = len(self.accepted) + len(self.quarantined)
        unmatched = sum(
            1 for q in self.quarantined if q.reason in {"unmatched_skill", "unmatched_account"}
        )
        return round(100.0 * unmatched / total, 2) if total else 0.0

    def summary(self) -> dict:
        return {
            "extract": self.extract,
            "source_file": self.source_file,
            "rows_received": self.rows_received,
            "accepted": len(self.accepted),
            "quarantined": [asdict(q) for q in self.quarantined],
            "unmatched_join_pct": self.unmatched_join_pct,
            "loaded_at": self.loaded_at,
        }


def validate_extract(name, rows, required, pk, known_skills, known_accounts=None):
    """Reject whole file on schema/PK/month/RP/forbidden-column defects;
    quarantine individual bad rows. Never silently drop or coerce."""
    if not rows:
        raise ValueError(f"{name}: empty extract - reject file")
    cols = {c.lower() for c in rows[0]}
    if FORBIDDEN_COLUMNS & cols:
        raise ValueError(f"{name}: forbidden payroll/comp column - reject file")
    if not {c.lower() for c in required} <= cols:
        raise ValueError(f"{name}: missing columns {sorted(set(required) - set(rows[0]))}")
    pks = [r.get(pk) for r in rows]
    if None in pks or len(pks) != len(set(pks)):
        raise ValueError(f"{name}: duplicate/missing primary key {pk} - reject file")
    report = LoadReport(name, rows_received=len(rows))
    for r in rows:
        if r.get("rp") not in PILOT_RPS:
            raise ValueError(f"{name}: invalid rp {r.get('rp')!r} - reject file")
        if "month" in r and not MONTH_RE.match(str(r["month"])):
            raise ValueError(f"{name}: invalid month {r['month']!r} - reject file")
        reason = None
        if known_accounts is not None and r.get("account_id") not in known_accounts:
            reason = "unmatched_account"
        elif "skill_id" in r and r.get("skill_id") not in known_skills:
            reason = "unmatched_skill"
        elif r.get("fte", 0) < 0 or r.get("revenue", 0) < 0:
            reason = "negative_value"
        elif not 0 <= r.get("probability", 0.5) <= 1:
            reason = "probability_out_of_range"
        elif r.get("ageing_days", 0) < 0:
            reason = "negative_ageing"
        elif r.get("extract_age_days", 0) > STALE_DAYS:
            reason = "stale_extract"
        if reason:
            report.quarantined.append(QuarantineRow(name, str(r[pk]), reason, row_hash=row_hash(r)))
        else:
            accepted = dict(r)
            accepted["spine_line_id"] = spine_line_id(
                name, r["rp"], r.get("skill_id", ""), r.get("month", ""), r.get("account_id", "")
            )
            accepted["row_hash"] = row_hash(r)
            report.accepted.append(accepted)
    return report


@dataclass
class ReconResult:
    kind: str
    rp: str
    month: str
    matched_fte: float
    unmatched_fte: float
    unmatched_pct: float
    variance_pct: float
    gate_pass: bool
    exceptions: list = field(default_factory=list)


def reconcile(kind, left, right, owner_role="RP Lead"):
    """left/right: {(rp, skill, month): fte}. Per-RP results; never netted.

    Returns one ReconResult per RP present, sorted by RP for determinism.
    Gate failure yields blocking exceptions with owners, not silent passes.
    """
    results = []
    for rp in sorted({k[0] for k in set(left) | set(right)}):
        keys = sorted(k for k in set(left) | set(right) if k[0] == rp)
        matched = sum(min(left.get(k, 0.0), right.get(k, 0.0)) for k in keys)
        unmatched = sum(abs(left.get(k, 0.0) - right.get(k, 0.0)) for k in keys)
        total = sum(left.get(k, 0.0) for k in keys)
        variance = (
            round(100.0 * (sum(right.get(k, 0.0) for k in keys) - total) / total, 2)
            if total
            else 0.0
        )
        unmatched_pct = round(100.0 * unmatched / total, 2) if total else 0.0
        gate = unmatched_pct <= UNMATCHED_GATE_PCT and abs(variance) <= VARIANCE_GATE_PCT
        exceptions = (
            [
                {
                    "kind": "recon_gate_breach",
                    "spine_ref": "/".join(k),
                    "left_fte": left.get(k, 0.0),
                    "right_fte": right.get(k, 0.0),
                    "owner_role": owner_role,
                    "blocking": True,
                }
                for k in keys
                if left.get(k, 0.0) != right.get(k, 0.0)
            ]
            if not gate
            else []
        )
        results.append(
            ReconResult(
                kind,
                rp,
                keys[0][2] if keys else "",
                round(matched, 2),
                round(unmatched, 2),
                unmatched_pct,
                variance,
                gate,
                exceptions,
            )
        )
    return results


def three_reconciliations(*, affordable, demand, skill_demand, atp_official, open_role_fte=None):
    """Spec §3: revenue->official ATP; ambition->RP line; skill demand->RP line."""
    skill = dict(skill_demand)
    if open_role_fte:  # open-role FTE reported alongside skill demand
        for k, v in open_role_fte.items():
            skill[k] = skill.get(k, 0.0) + v
    return (
        reconcile("revenue->official_atp", affordable, atp_official, "TSC/Finance")
        + reconcile("ambition->rp_line", demand, atp_official)
        + reconcile("skill_demand->rp_line", skill, atp_official)
    )


# --- Registered rules (deterministic; agent prose explains, never overrides)
@dataclass
class Rule:
    rule_id: str
    description: str
    inputs: tuple
    logic_ref: str
    owner_role: str
    accepted: bool = True
    version: int = 1
    effective_cycle: str = "2027-02"


def rule_affordability_cap(revenue_growth, headcount_growth, cap_ratio=1 / 3):
    """Headcount growth <= cap_ratio of revenue growth (workshop formula)."""
    if cap_ratio <= 0:
        raise ValueError("cap_ratio must be positive")
    return headcount_growth <= revenue_growth * cap_ratio + 1e-9


def rule_reskill_before_buy(reskillable_fte, buy_fte):
    return buy_fte == 0 or reskillable_fte == 0


def rule_convergence(ambition_fte, atp_fte, tolerance_pct=10.0):
    if ambition_fte <= 0:
        return atp_fte == 0
    return abs(100.0 * (atp_fte - ambition_fte) / ambition_fte) <= tolerance_pct


def rule_5b_split(mix: dict, channels=("build", "buy", "borrow", "bot", "boost")):
    return (
        set(mix) <= set(channels)
        and all(v >= 0 for v in mix.values())
        and abs(sum(mix.values()) - 1.0) <= 0.001
    )


def rule_contractor(contractor_fte, total_fte, ageing_days, cap_pct=20.0, max_ageing=90):
    if total_fte <= 0:
        return contractor_fte == 0
    return 100.0 * contractor_fte / total_fte <= cap_pct and ageing_days <= max_ageing


RULES = [
    Rule(
        "RULE-CONVERGE",
        "ambition->ATP within tolerance",
        ("ambition_fte", "atp_fte"),
        "rule_convergence",
        "RP Lead",
    ),
    Rule(
        "RULE-5B-SPLIT",
        "5B mix sums to 1 over known channels",
        ("mix",),
        "rule_5b_split",
        "RP Lead",
    ),
    Rule(
        "RULE-AFFORD-CAP",
        "headcount growth <= 1/3 revenue growth",
        ("revenue_growth", "headcount_growth"),
        "rule_affordability_cap",
        "TSC/Finance",
    ),
    Rule(
        "RULE-RESKILL-FIRST",
        "reskill before external buy",
        ("reskillable_fte", "buy_fte"),
        "rule_reskill_before_buy",
        "RP Lead",
    ),
    Rule(
        "RULE-CONTRACTOR",
        "contractor cap + ageing limit",
        ("contractor_fte", "total_fte", "ageing_days"),
        "rule_contractor",
        "RP Lead",
    ),
]


def rule_cases(rp: str) -> dict:
    """One passing + one failing synthetic case per rule, per pilot RP."""
    scale = 1.0 if rp == "SAP" else 0.75
    return {
        "RULE-CONVERGE": (
            rule_convergence(40 * scale, 38 * scale),
            rule_convergence(40 * scale, 20 * scale),
        ),
        "RULE-5B-SPLIT": (
            rule_5b_split({"build": 0.4, "buy": 0.3, "borrow": 0.1, "bot": 0.1, "boost": 0.1}),
            rule_5b_split({"build": 0.4, "buy": 0.3}),
        ),
        "RULE-AFFORD-CAP": (rule_affordability_cap(0.09, 0.03), rule_affordability_cap(0.09, 0.05)),
        "RULE-RESKILL-FIRST": (
            rule_reskill_before_buy(0, 5 * scale),
            rule_reskill_before_buy(3 * scale, 5 * scale),
        ),
        "RULE-CONTRACTOR": (
            rule_contractor(2 * scale, 40 * scale, 30),
            rule_contractor(20 * scale, 40 * scale, 30),
        ),
    }


def _self_checks() -> dict:
    known = {"SKILL-SYN-CORE", "SKILL-SYN-DATA"}
    rows = [
        {
            "line_id": "AMB-1",
            "account_id": "ACCT-SYN-001",
            "rp": "SAP",
            "skill_id": "SKILL-SYN-CORE",
            "month": "2027-02",
            "fte": 40.0,
            "extract_age_days": 3,
        },
        {
            "line_id": "AMB-2",
            "account_id": "ACCT-SYN-001",
            "rp": "SAP",
            "skill_id": "SKILL-SYN-UNKNOWN",
            "month": "2027-02",
            "fte": 10.0,
            "extract_age_days": 3,
        },
        {
            "line_id": "AMB-3",
            "account_id": "ACCT-SYN-002",
            "rp": "Oracle",
            "skill_id": "SKILL-SYN-DATA",
            "month": "2027-02",
            "fte": -2.0,
            "extract_age_days": 3,
        },
        {
            "line_id": "AMB-4",
            "account_id": "ACCT-SYN-002",
            "rp": "Oracle",
            "skill_id": "SKILL-SYN-CORE",
            "month": "2027-02",
            "fte": 30.0,
            "extract_age_days": 60,
        },
        {
            "line_id": "AMB-5",
            "account_id": "ACCT-SYN-999",
            "rp": "SAP",
            "skill_id": "SKILL-SYN-CORE",
            "month": "2027-02",
            "fte": 5.0,
            "probability": 1.5,
            "extract_age_days": 3,
        },
    ]
    manifest = {
        "AMB-2": "unmatched_skill",
        "AMB-3": "negative_value",
        "AMB-4": "stale_extract",
        "AMB-5": "unmatched_account",
    }
    report = validate_extract(
        "ambition",
        rows,
        {"line_id", "rp", "skill_id", "month", "fte"},
        "line_id",
        known,
        known_accounts={"ACCT-SYN-001", "ACCT-SYN-002"},
    )
    assert {q.row_ref: q.reason for q in report.quarantined} == manifest  # 100% planted
    assert [r["line_id"] for r in report.accepted] == ["AMB-1"]
    assert report.accepted[0]["spine_line_id"].startswith("SPINE-")
    assert report.accepted[0]["row_hash"] and report.quarantined[0].row_hash
    # Reject-file cases: duplicate PK, forbidden comp column, bad month/RP, missing col.
    bad_files = [
        [dict(rows[0]), dict(rows[0])],
        [dict(rows[0], salary=1)],
        [dict(rows[0], month="2027-13")],
        [dict(rows[0], rp="NOPE")],
        [{k: v for k, v in rows[0].items() if k != "fte"}],
    ]
    for bad in bad_files:
        try:
            validate_extract(
                "ambition", bad, {"line_id", "rp", "skill_id", "month", "fte"}, "line_id", known
            )
            raise AssertionError("should have rejected file")
        except ValueError:
            pass
    demand = {
        ("SAP", "SKILL-SYN-CORE", "2027-02"): 40.0,
        ("Oracle", "SKILL-SYN-CORE", "2027-02"): 30.0,
    }
    atp = {
        ("SAP", "SKILL-SYN-CORE", "2027-02"): 38.0,
        ("Oracle", "SKILL-SYN-CORE", "2027-02"): 30.0,
    }
    affordable = {k: v * 0.9 for k, v in demand.items()}
    recons = three_reconciliations(
        affordable=affordable, demand=demand, skill_demand=demand, atp_official=atp
    )
    assert len(recons) == 6  # 3 kinds x 2 RPs, never netted
    ambition_sap = next(r for r in recons if r.kind == "ambition->rp_line" and r.rp == "SAP")
    assert (ambition_sap.matched_fte, ambition_sap.unmatched_fte) == (38.0, 2.0)
    assert ambition_sap.unmatched_pct == 5.0 and ambition_sap.gate_pass
    # Gate failure -> blocking exceptions with owners.
    breached = reconcile(
        "ambition->rp_line",
        demand,
        {("SAP", "SKILL-SYN-CORE", "2027-02"): 10.0, ("Oracle", "SKILL-SYN-CORE", "2027-02"): 30.0},
    )
    sap = next(r for r in breached if r.rp == "SAP")
    assert not sap.gate_pass and sap.exceptions and sap.exceptions[0]["blocking"]
    assert sap.exceptions[0]["owner_role"]
    # Every priority rule: pass + fail case for SAP and Oracle.
    for rp in sorted(PILOT_RPS):
        for rule_id, (passing, failing) in rule_cases(rp).items():
            assert passing and not failing, (rp, rule_id)
    # Regression: re-running same inputs is bit-identical in totals.
    again = three_reconciliations(
        affordable=affordable, demand=demand, skill_demand=demand, atp_official=atp
    )
    assert [asdict(r) for r in recons] == [asdict(r) for r in again]
    return {
        "load": report.summary(),
        "reconciliations": [asdict(r) for r in recons],
        "rules": [asdict(r) for r in RULES],
        "rule_cases": {
            rp: {k: list(v) for k, v in rule_cases(rp).items()} for rp in sorted(PILOT_RPS)
        },
    }


def main() -> None:
    logger.info("%s", json.dumps(_self_checks(), indent=2))
    logger.info("OK: planted defects detected; reconciliations + rules pass (synthetic)")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
