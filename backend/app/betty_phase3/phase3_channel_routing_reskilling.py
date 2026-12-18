"""Betty Phase 3 - channel routing & reskilling. Synthetic only.

Ordered deterministic checks: reskill/build before buy. Every check is
logged in the rationale trace. Recommendation is not a commitment; owner
sign-off is recorded separately in the decision log. Aggregate bench counts
only - no person names or individual records. Bench is allocated (not just
observed) across a batch so one bench seat cannot fill two roles.
"""

import logging
from collections import Counter, defaultdict
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

STATUSES = {"open", "filled", "cancelled"}
CHANNELS = ("reskill", "internal", "contractor", "external_hire", "unrouted")
MIN_CONFIDENCE = 0.6
CONTRACTOR_MAX_MONTHS = 6


@dataclass
class OpenRole:
    role_id: str
    account_id: str
    rp: str
    skill_id: str
    level: str
    location: str
    ageing_days: int
    start_window_weeks: int = 8
    duration_months: int = 12
    status: str = "open"
    owner: str = "rp_lead_role"
    month: str = "2027-02"
    extract_date: str = "2027-01-08"
    source_system: str = "synthetic_open_roles"
    spine_line_id: str = ""

    def __post_init__(self) -> None:
        if not self.role_id or not self.account_id or not self.skill_id:
            raise ValueError("role_id, account_id and skill_id are required")
        if self.status not in STATUSES:
            raise ValueError(f"invalid status: {self.status!r}")
        if self.ageing_days < 0 or self.start_window_weeks < 0 or self.duration_months <= 0:
            raise ValueError("ageing/window must be >= 0 and duration > 0")
        if not self.spine_line_id:
            self.spine_line_id = f"spine_{self.role_id}"

    @property
    def ageing_band(self) -> str:
        return (
            "90+"
            if self.ageing_days >= 90
            else "60-89"
            if self.ageing_days >= 60
            else "30-59"
            if self.ageing_days >= 30
            else "0-29"
        )

    @property
    def priority(self) -> str:
        # Ageing raises priority/escalation only; it never auto-approves a channel.
        return (
            "escalated"
            if self.ageing_days >= 90
            else "high"
            if self.ageing_days >= 60
            else "normal"
            if self.ageing_days >= 30
            else "low"
        )


@dataclass
class RouteDecision:
    role_id: str
    channel: str  # reskill | internal | contractor | external_hire | unrouted
    rationale: list[str] = field(default_factory=list)
    ageing_band: str = ""
    owner: str = ""
    needs_sign_off: str = ""
    priority: str = "low"
    next_action: str = ""
    due: str = ""
    rp: str = ""
    skill_id: str = ""
    month: str = ""
    provenance: dict = field(default_factory=dict)


# (from_skill, to_skill) -> (ramp_weeks, confidence)
SKILL_ADJACENCY: dict[tuple[str, str], tuple[int, float]] = {
    ("skill_java", "skill_sap_abap"): (6, 0.8),
    ("skill_sql", "skill_oracle_fusion"): (5, 0.75),
}

_NEXT = {
    "reskill": ("engine lead to confirm reskill cohort", "engine_lead_role"),
    "internal": ("engine lead to confirm internal move", "engine_lead_role"),
    "contractor": ("rp lead to approve contractor engagement", "rp_lead_role"),
    "external_hire": ("rp lead + finance to sign off buy", "rp_lead_role"),
    "unrouted": ("owner to resolve blocking reason", "finance_role"),
}


def _finish(d: RouteDecision, channel: str) -> RouteDecision:
    d.channel = channel
    d.next_action, d.needs_sign_off = _NEXT[channel]
    d.due = "immediate" if d.priority == "escalated" else "7d" if d.priority == "high" else "30d"
    return d


def route(
    role: OpenRole,
    bench: Counter,
    affordability_headroom: float,
    contractor_allowed: bool = True,
    adjacency: dict | None = None,
    allocate: bool = False,
) -> RouteDecision:
    """bench: Counter[(skill_id, location)] of aggregate available counts.

    With allocate=True a successful reskill/internal route decrements bench.
    """
    adjacency = SKILL_ADJACENCY if adjacency is None else adjacency
    d = RouteDecision(
        role.role_id,
        "unrouted",
        ageing_band=role.ageing_band,
        owner=role.owner,
        priority=role.priority,
        rp=role.rp,
        skill_id=role.skill_id,
        month=role.month,
        provenance={
            "source_system": role.source_system,
            "extract_date": role.extract_date,
            "owner": role.owner,
            "spine_line_id": role.spine_line_id,
        },
    )
    if role.status != "open":
        d.rationale.append(f"status={role.status}, not routed")
        return _finish(d, "unrouted")
    # 1. Reskill/build before buy (deterministic order: sorted adjacency)
    for (frm, to), (ramp, conf) in sorted(adjacency.items()):
        if to != role.skill_id:
            continue
        available = bench[(frm, role.location)]
        if available <= 0:
            d.rationale.append(f"reskill check: no adjacent {frm} bench in {role.location}")
        elif conf < MIN_CONFIDENCE:
            d.rationale.append(f"reskill check: {frm} confidence {conf} below {MIN_CONFIDENCE}")
        elif ramp > role.start_window_weeks:
            d.rationale.append(
                f"reskill check: {frm} ramp {ramp}w exceeds window {role.start_window_weeks}w"
            )
        else:
            d.rationale.append(
                f"reskill check passed: adjacent {frm} bench={available}, ramp {ramp}w, conf {conf}"
            )
            if allocate:
                bench[(frm, role.location)] -= 1
            return _finish(d, "reskill")
    # 2. Internal exact-skill move
    exact = bench[(role.skill_id, role.location)]
    if exact > 0:
        d.rationale.append(f"internal check passed: exact-skill bench={exact} in {role.location}")
        if allocate:
            bench[(role.skill_id, role.location)] -= 1
        return _finish(d, "internal")
    d.rationale.append("internal check: no exact-skill bench")
    # 3. Contractor for short/spike demand
    if contractor_allowed and role.duration_months <= CONTRACTOR_MAX_MONTHS:
        d.rationale.append(
            f"contractor check passed: short duration "
            f"{role.duration_months}mo, contractor rules pass"
        )
        return _finish(d, "contractor")
    d.rationale.append(
        f"contractor check failed: allowed={contractor_allowed}, duration {role.duration_months}mo"
    )
    # 4. External hire only with affordability headroom (sign-off still required)
    if affordability_headroom > 0:
        d.rationale.append(
            f"external hire check passed: affordability headroom "
            f"{affordability_headroom} FTE; sign-off required, not committed"
        )
        return _finish(d, "external_hire")
    d.rationale.append("unrouted: no bench, contractor rules fail, no affordability headroom")
    return _finish(d, "unrouted")


def validate_roles(
    roles: list[OpenRole], known_accounts: set[str], known_skills: set[str], joined_keys: set[tuple]
) -> dict:
    """Quarantine duplicates/unknowns; flag roles joining to no ambition/ATP line."""
    seen, accepted, quarantined, unjoined = set(), [], [], []
    for role in roles:
        if role.role_id in seen:
            quarantined.append(
                {"role_id": role.role_id, "reason": "duplicate role_id", "owner": role.owner}
            )
            continue
        seen.add(role.role_id)
        if role.account_id not in known_accounts or role.skill_id not in known_skills:
            quarantined.append(
                {"role_id": role.role_id, "reason": "unknown account/skill", "owner": role.owner}
            )
            continue
        accepted.append(role)
        if (role.account_id, role.rp, role.skill_id) not in joined_keys:
            unjoined.append(
                {"role_id": role.role_id, "reason": "no ambition/ATP join", "owner": role.owner}
            )
    return {
        "received": len(roles),
        "accepted": accepted,
        "quarantined": quarantined,
        "unjoined": unjoined,
        "unmatched_pct": round(100.0 * len(quarantined) / len(roles), 2) if roles else 0.0,
    }


def route_batch(
    roles: list[OpenRole],
    bench: Counter,
    headroom_by_rp_month: dict[tuple, float],
    contractor_allowed: bool = True,
) -> list[RouteDecision]:
    """Route in ageing-descending order, allocating bench and headroom."""
    remaining_bench = Counter(bench)
    remaining_headroom = dict(headroom_by_rp_month)
    decisions = []
    for role in sorted(roles, key=lambda r: (-r.ageing_days, r.role_id)):
        key = (role.rp, role.month)
        decision = route(
            role, remaining_bench, remaining_headroom.get(key, 0), contractor_allowed, allocate=True
        )
        if decision.channel == "external_hire":
            remaining_headroom[key] = remaining_headroom.get(key, 0) - 1
        decisions.append(decision)
    return sorted(decisions, key=lambda d: d.role_id)


def channel_mix(decisions: list[RouteDecision]) -> Counter:
    return Counter(d.channel for d in decisions)


def aggregate(decisions: list[RouteDecision]) -> dict:
    by_key: dict[tuple, Counter] = defaultdict(Counter)
    ageing = Counter()
    for d in decisions:
        by_key[(d.rp, d.skill_id, d.month)][d.channel] += 1
        ageing[d.ageing_band] += 1
    routed = [d for d in decisions if d.channel != "unrouted"]
    # Compliance: share of routed roles filled without buying externally.
    compliant = [d for d in routed if d.channel in {"reskill", "internal", "contractor"}]
    return {
        "mix_by_rp_skill_month": {k: dict(v) for k, v in sorted(by_key.items())},
        "channel_mix": dict(channel_mix(decisions)),
        "reskill_before_buy_compliance_pct": round(100.0 * len(compliant) / len(routed), 2)
        if routed
        else 0.0,
        "unrouted": [
            {
                "role_id": d.role_id,
                "owner": d.owner,
                "reason": d.rationale[-1] if d.rationale else "",
            }
            for d in decisions
            if d.channel == "unrouted"
        ],
        "ageing_histogram": {b: ageing.get(b, 0) for b in ("0-29", "30-59", "60-89", "90+")},
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    bench = Counter({("skill_java", "loc_sg"): 3, ("skill_oracle_fusion", "loc_sg"): 2})
    roles = [
        OpenRole("role_1", "acct_alpha", "rp_sap", "skill_sap_abap", "L7", "loc_sg", 45),
        OpenRole("role_2", "acct_beta", "rp_oracle", "skill_oracle_fusion", "L8", "loc_sg", 10),
        OpenRole(
            "role_3",
            "acct_alpha",
            "rp_sap",
            "skill_sap_basis",
            "L7",
            "loc_sg",
            95,
            duration_months=3,
        ),
        OpenRole("role_4", "acct_gamma", "rp_sap", "skill_niche", "L9", "loc_sg", 120),
        OpenRole("role_5", "acct_beta", "rp_oracle", "skill_oracle_hcm", "L8", "loc_sg", 20),
    ]
    # role_5: no bench/contractor path, but headroom exists -> external_hire.
    decisions = route_batch(roles, bench, {("rp_sap", "2027-02"): 0, ("rp_oracle", "2027-02"): 1})
    for d in decisions:
        logger.info(
            "%s %s %s %s | %s",
            d.role_id,
            d.channel,
            d.ageing_band,
            d.priority,
            "; ".join(d.rationale),
        )
    agg = aggregate(decisions)
    logger.info("aggregate: %s", agg)
    assert [d.channel for d in decisions] == [
        "reskill",
        "internal",
        "contractor",
        "unrouted",
        "external_hire",
    ]
    assert agg["ageing_histogram"]["90+"] == 2 and agg["unrouted"][0]["role_id"] == "role_4"
    assert decisions[3].priority == "escalated" and decisions[3].channel == "unrouted"
    # Bench allocation: one java seat cannot reskill-fill two ABAP roles.
    two = [
        OpenRole(f"role_a{i}", "acct_alpha", "rp_sap", "skill_sap_abap", "L7", "loc_sg", 10)
        for i in (1, 2)
    ]
    got = route_batch(two, Counter({("skill_java", "loc_sg"): 1}), {})
    assert [d.channel for d in got] == ["reskill", "unrouted"]
    # Validation: duplicates/unknowns quarantined, unjoined flagged not hidden.
    check = validate_roles(
        [*roles, roles[0]],
        {"acct_alpha", "acct_beta", "acct_gamma"},
        {
            "skill_sap_abap",
            "skill_oracle_fusion",
            "skill_sap_basis",
            "skill_niche",
            "skill_oracle_hcm",
        },
        {("acct_alpha", "rp_sap", "skill_sap_abap")},
    )
    assert check["received"] == 6 and len(check["quarantined"]) == 1 and check["unjoined"]
    logger.info("OK")
