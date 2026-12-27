#!/usr/bin/env python3
"""Betty Phase 3: pilot support & RP review (implemented).

Synthetic data only; safe for a public repo. Stdlib only, deterministic.
Run: python3 phase3_pilot_support_rp_review.py

Monthly cycle per pilot RP -> validate extracts -> draft brief with
provenance on every figure -> exception queue -> owner review/sign-off
gate (blocking exceptions need an explicit waiver) -> append-only
decision log. Agents draft; named owners (roles here) sign off.
No autonomous headcount/budget/hire commits; no payroll/comp fields.
"""

import hashlib
import json
import logging
import re
from dataclasses import asdict, dataclass, field

logger = logging.getLogger(__name__)

PILOT_RPS = ("SAP", "Oracle")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
FORBIDDEN_FIELDS = {"payroll", "compensation", "salary", "comp"}
STATES = ("draft", "in_review", "signed_off", "returned")
# Allowed transitions; signed_off is terminal for a cycle.
TRANSITIONS = {
    "draft": {"in_review"},
    "in_review": {"signed_off", "returned"},
    "returned": {"in_review"},
    "signed_off": set(),
}


@dataclass(frozen=True)
class ReviewConfig:
    """Workshop-set values are configuration, not constants."""

    unmatched_gate_pct: float = 5.0
    variance_gate_pct: float = 10.0
    stale_days: int = 35
    review_sla_days: int = 5
    deputy_owner_role: str = "Deputy RP Lead"
    ageing_alert_days: int = 60

    def __post_init__(self):
        if not 0 <= self.unmatched_gate_pct <= 100:
            raise ValueError("unmatched_gate_pct must be within 0..100")
        if self.stale_days <= 0 or self.review_sla_days <= 0:
            raise ValueError("stale_days/review_sla_days must be positive")


def _check_month(month: str) -> None:
    if not MONTH_RE.match(month or ""):
        raise ValueError(f"invalid month {month!r} (want YYYY-MM)")


def _check_no_forbidden(obj) -> None:
    bad = FORBIDDEN_FIELDS & {k.lower() for k in vars(obj)}
    if bad:
        raise ValueError(f"forbidden payroll/comp field(s): {sorted(bad)}")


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
    extract_age_days: int = 3

    @property
    def join_key(self):  # Option A; surrogate stored alongside (Option B)
        return (self.rp, self.skill_id, self.month)

    @property
    def spine_line_id(self) -> str:
        raw = f"ambition|{self.rp}|{self.skill_id}|{self.month}|{self.account_id}"
        return "SPINE-" + hashlib.sha256(raw.encode()).hexdigest()[:12]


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
    extract_age_days: int = 3

    @property
    def join_key(self):
        return (self.rp, self.skill_id, self.month)


@dataclass
class OpenRole:
    role_id: str
    account_id: str
    rp: str
    skill_id: str
    ageing_days: int
    status: str = "open"
    source: str = "synthetic-roles"
    extract_date: str = "2027-01-08"
    owner_role: str = "RP Lead"


@dataclass
class ReviewException:
    exception_id: str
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
    config: ReviewConfig = field(default_factory=ReviewConfig)
    state: str = "draft"
    exceptions: list = field(default_factory=list)
    decisions: list = field(default_factory=list)
    brief: dict = field(default_factory=dict)
    quarantined: list = field(default_factory=list)

    def __post_init__(self):
        if self.rp not in PILOT_RPS:
            raise ValueError(f"rp {self.rp!r} not in pilot {PILOT_RPS}")
        _check_month(self.month)

    def _transition(self, to: str) -> None:
        if to not in TRANSITIONS[self.state]:
            raise ValueError(f"illegal transition {self.state} -> {to}")
        self.state = to

    def _add_exception(self, kind, ref, impact, owner, blocking=True):
        exc = ReviewException(
            f"EXC-{self.cycle_id}-{len(self.exceptions) + 1}",
            kind,
            ref,
            round(float(impact), 2),
            owner,
            blocking,
        )
        self.exceptions.append(exc)
        return exc


def validate_lines(cycle: ReviewCycle, ambition, atp, roles=()):
    """Reject file-level defects; quarantine bad rows (never drop silently).

    Returns (accepted_ambition, accepted_atp, accepted_roles).
    """
    for line in list(ambition) + list(atp) + list(roles):
        _check_no_forbidden(line)
        if line.rp != cycle.rp:
            raise ValueError(f"line rp {line.rp!r} != cycle rp {cycle.rp!r}")
        month = getattr(line, "month", cycle.month)
        _check_month(month)
    keys = [(a.account_id, a.rp, a.skill_id, a.month) for a in ambition]
    if len(keys) != len(set(keys)):
        raise ValueError("duplicate ambition primary key - reject file")
    ids = [a.atp_line_id for a in atp]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate atp_line_id - reject file")
    acc_a, acc_t, acc_r = [], [], []
    for a in ambition:
        if a.demand_fte < 0:
            cycle.quarantined.append((a.spine_line_id, "negative_fte"))
            cycle._add_exception("negative_fte", a.spine_line_id, abs(a.demand_fte), "CG Lead")
        elif a.extract_age_days > cycle.config.stale_days:
            cycle.quarantined.append((a.spine_line_id, "stale_extract"))
            cycle._add_exception("stale_extract", a.spine_line_id, a.demand_fte, "Extract Owner")
        else:
            acc_a.append(a)
    for t in atp:
        if t.atp_fte < 0:
            cycle.quarantined.append((t.atp_line_id, "negative_fte"))
            cycle._add_exception("negative_fte", t.atp_line_id, abs(t.atp_fte), "RP Lead")
        elif t.extract_age_days > cycle.config.stale_days:
            cycle.quarantined.append((t.atp_line_id, "stale_extract"))
            cycle._add_exception("stale_extract", t.atp_line_id, t.atp_fte, "Extract Owner")
        else:
            acc_t.append(t)
    for r in roles:
        if r.ageing_days < 0 or r.status not in {"open", "filled", "cancelled"}:
            cycle.quarantined.append((r.role_id, "invalid_role"))
            cycle._add_exception("invalid_role", r.role_id, 1.0, "RP Lead")
        else:
            acc_r.append(r)
    return acc_a, acc_t, acc_r


def _figure(value, source, extract_date, owner):
    return {
        "value": round(float(value), 2),
        "source": source,
        "extract_date": extract_date,
        "owner": owner,
    }


def draft_brief(cycle: ReviewCycle, ambition, atp, roles=()) -> dict:
    """Agent-drafted brief. Variance reported matched vs unmatched, never netted."""
    ambition, atp, roles = validate_lines(cycle, ambition, atp, roles)
    official = [t for t in atp if t.official_submission_flag]
    atp_by_key = {}
    for t in official:
        atp_by_key[t.join_key] = atp_by_key.get(t.join_key, 0.0) + t.atp_fte
    total = sum(a.demand_fte for a in ambition)
    matched = unmatched_fte = 0.0
    for a in ambition:
        if a.join_key in atp_by_key:
            matched += min(a.demand_fte, atp_by_key[a.join_key])
            unmatched_fte += abs(a.demand_fte - atp_by_key[a.join_key])
        else:  # never force-match
            unmatched_fte += a.demand_fte
            cycle._add_exception(
                "unmatched_join", f"{a.account_id}/{a.skill_id}", a.demand_fte, "TP&O Owner"
            )
    unmatched_pct = round(100.0 * unmatched_fte / total, 2) if total else 0.0
    atp_total = sum(t.atp_fte for t in official)
    variance_pct = round(100.0 * (atp_total - total) / total, 2) if total else 0.0
    if unmatched_pct > cycle.config.unmatched_gate_pct:
        cycle._add_exception("unmatched_gate_breach", cycle.cycle_id, unmatched_fte, "RP Lead")
    if abs(variance_pct) > cycle.config.variance_gate_pct:
        cycle._add_exception("variance_breach", cycle.cycle_id, abs(atp_total - total), "RP Lead")
    if not cycle.affordability_present:
        cycle._add_exception(
            "missing_affordability_extract", cycle.cycle_id, 0.0, "TSC/Finance", blocking=False
        )
    ageing = sorted(
        (r for r in roles if r.status == "open" and r.ageing_days > cycle.config.ageing_alert_days),
        key=lambda r: -r.ageing_days,
    )
    top = sorted(
        (e for e in cycle.exceptions if e.state == "open"),
        key=lambda e: (-e.fte_impact, e.exception_id),
    )
    src_a = ambition[0] if ambition else AmbitionLine("-", cycle.rp, "-", cycle.month, 0)
    src_t = official[0] if official else AtpLine("-", cycle.rp, "-", cycle.month, 0)
    cycle.brief = {
        "rp": cycle.rp,
        "month": cycle.month,
        "state": "DRAFT",
        "review_sla_days": cycle.config.review_sla_days,
        "deputy_owner_role": cycle.config.deputy_owner_role,
        "ambition_fte": _figure(total, src_a.source, src_a.extract_date, src_a.owner_role),
        "atp_official_fte": _figure(atp_total, src_t.source, src_t.extract_date, src_t.owner_role),
        "matched_fte": _figure(matched, "synthetic-reconciliation", src_t.extract_date, "RP Lead"),
        "unmatched_fte": _figure(
            unmatched_fte, "synthetic-reconciliation", src_t.extract_date, "TP&O Owner"
        ),
        "unmatched_join_pct": _figure(
            unmatched_pct, "synthetic-reconciliation", src_t.extract_date, "TP&O Owner"
        ),
        "variance_pct": _figure(
            variance_pct, "synthetic-reconciliation", src_t.extract_date, "RP Lead"
        ),
        "ageing_open_roles": [
            {
                "role_id": r.role_id,
                "ageing_days": r.ageing_days,
                "source": r.source,
                "extract_date": r.extract_date,
                "owner": r.owner_role,
            }
            for r in ageing
        ],
        "top_exceptions": [asdict(e) for e in top],
        "quarantined": [{"row_ref": r, "reason": why} for r, why in cycle.quarantined],
        "affordability": (
            "present" if cycle.affordability_present else "PLACEHOLDER RATIOS - extract missing"
        ),
        "decisions_requested": ["accept ambition->ATP gap plan"],
        "commitment": None,  # a draft commits nothing
    }
    cycle._transition("in_review")
    return cycle.brief


def _log(cycle, owner_role, sign_off, rationale, timestamp):
    if not owner_role or not rationale.strip():
        raise ValueError("owner_role and rationale are required for every decision")
    d = Decision(
        f"DEC-{cycle.cycle_id}-{len(cycle.decisions) + 1}",
        cycle.cycle_id,
        owner_role,
        sign_off,
        timestamp,
        rationale,
    )
    cycle.decisions.append(d)  # append-only
    return d


def return_for_rework(cycle, owner_role, rationale, timestamp="2027-01-15T10:00:00+08:00"):
    cycle._transition("returned")
    cycle.brief["state"] = "RETURNED"
    return _log(cycle, owner_role, "returned", rationale, timestamp)


def sign_off(
    cycle, owner_role, rationale, waive_blocking=False, timestamp="2027-01-15T10:00:00+08:00"
) -> Decision:
    if cycle.state != "in_review":
        raise ValueError(f"cannot sign off from state {cycle.state!r}")
    blocking = [e for e in cycle.exceptions if e.blocking and e.state == "open"]
    if blocking and not waive_blocking:
        raise PermissionError(
            f"{cycle.rp}: {len(blocking)} blocking exception(s); "
            "owner waiver with rationale required"
        )
    decision = _log(cycle, owner_role, "waived" if blocking else "accepted", rationale, timestamp)
    cycle._transition("signed_off")
    cycle.brief["state"] = "SIGNED_OFF"
    cycle.brief["commitment"] = {"decision_id": decision.decision_id, "owner_role": owner_role}
    return decision


def synthetic_extracts(rp: str):
    ambition = [
        AmbitionLine("ACCT-SYN-001", rp, "SKILL-SYN-CORE", "2027-02", 40.0),
        AmbitionLine("ACCT-SYN-002", rp, "SKILL-SYN-DATA", "2027-02", 25.0),
    ]
    atp = [
        AtpLine(f"ATP-SYN-{rp}-1", rp, "SKILL-SYN-CORE", "2027-02", 38.0),
        AtpLine(f"ATP-SYN-{rp}-2", rp, "SKILL-SYN-DATA", "2027-02", 24.0),
    ]
    roles = [OpenRole(f"ROLE-SYN-{rp}-1", "ACCT-SYN-001", rp, "SKILL-SYN-CORE", 75)]
    if rp == "SAP":  # planted taxonomy mismatch -> exception, never force-match
        ambition.append(AmbitionLine("ACCT-SYN-003", rp, "SKILL-SYN-UNKNOWN", "2027-02", 10.0))
    return ambition, atp, roles


def _self_checks() -> dict:
    results = {}
    for rp in PILOT_RPS:
        cycle = ReviewCycle(
            f"CYCLE-{rp}-2027-02", rp, "2027-02", affordability_present=(rp == "SAP")
        )
        brief = draft_brief(cycle, *synthetic_extracts(rp))
        for key in (
            "ambition_fte",
            "atp_official_fte",
            "matched_fte",
            "unmatched_fte",
            "unmatched_join_pct",
            "variance_pct",
        ):
            assert {"value", "source", "extract_date", "owner"} <= set(brief[key]), key
        assert brief["ageing_open_roles"] and brief["commitment"] is None
        if rp == "SAP":
            assert any(e.kind == "unmatched_join" for e in cycle.exceptions)
            try:
                sign_off(cycle, "RP Lead", "looks fine")
                raise AssertionError("gate should have blocked sign-off")
            except PermissionError:
                pass
            sign_off(
                cycle,
                "RP Lead",
                "waive: mapping fix owned by TP&O, due next cycle",
                waive_blocking=True,
            )
            assert cycle.decisions[-1].sign_off == "waived"
        else:
            assert "PLACEHOLDER" in brief["affordability"]
            sign_off(cycle, "RP Lead", "accept; affordability flagged")
        assert cycle.state == "signed_off" and cycle.decisions
        assert brief["commitment"]["decision_id"] == cycle.decisions[-1].decision_id
        results[rp] = {
            "brief": brief,
            "exceptions": [asdict(e) for e in cycle.exceptions],
            "decisions": [asdict(d) for d in cycle.decisions],
        }
    # Validation: bad RP/month, duplicate keys, negative/stale quarantine, return path.
    for bad in (
        lambda: ReviewCycle("C", "NOPE", "2027-02"),
        lambda: ReviewCycle("C", "SAP", "2027-13"),
    ):
        try:
            bad()
            raise AssertionError("should reject")
        except ValueError:
            pass
    c = ReviewCycle("CYCLE-SAP-VAL", "SAP", "2027-02")
    dup = [AmbitionLine("A", "SAP", "S", "2027-02", 1.0)] * 2
    try:
        draft_brief(c, dup, [])
        raise AssertionError("dup should reject")
    except ValueError:
        pass
    c2 = ReviewCycle("CYCLE-SAP-Q", "SAP", "2027-02")
    draft_brief(
        c2,
        [
            AmbitionLine("A", "SAP", "SKILL-SYN-CORE", "2027-02", -1.0),
            AmbitionLine("B", "SAP", "SKILL-SYN-CORE", "2027-02", 5.0, extract_age_days=60),
        ],
        [AtpLine("T1", "SAP", "SKILL-SYN-CORE", "2027-02", 5.0)],
    )
    assert {why for _, why in c2.quarantined} == {"negative_fte", "stale_extract"}
    return_for_rework(c2, "RP Lead", "fix quarantined rows")
    assert c2.state == "returned" and c2.decisions[-1].sign_off == "returned"
    return results


def main() -> None:
    logger.info("%s", json.dumps(_self_checks(), indent=2))
    logger.info("OK: validate -> draft -> gate -> sign-off/return -> decision log (synthetic)")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
