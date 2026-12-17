"""Betty Phase 3 - channel routing & reskilling. Synthetic only.

Ordered deterministic checks: reskill/build before buy. Recommendation is
not a commitment; owner sign-off is recorded separately in the decision log.
Aggregate bench counts only - no person names or individual records.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field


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

    @property
    def ageing_band(self) -> str:
        return "90+" if self.ageing_days >= 90 else "60-89" if self.ageing_days >= 60 \
            else "30-59" if self.ageing_days >= 30 else "0-29"


@dataclass
class RouteDecision:
    role_id: str
    channel: str  # reskill | internal | contractor | external_hire | unrouted
    rationale: list[str] = field(default_factory=list)
    ageing_band: str = ""
    owner: str = ""
    needs_sign_off: str = ""


# (from_skill, to_skill) -> (ramp_weeks, confidence)
SKILL_ADJACENCY: dict[tuple[str, str], tuple[int, float]] = {
    ("skill_java", "skill_sap_abap"): (6, 0.8),
    ("skill_sql", "skill_oracle_fusion"): (5, 0.75),
}


def route(role: OpenRole, bench: Counter, affordability_headroom: float,
          contractor_allowed: bool = True) -> RouteDecision:
    """bench: Counter[(skill_id, location)] of aggregate available counts."""
    d = RouteDecision(role.role_id, "unrouted", ageing_band=role.ageing_band,
                      owner=role.owner)
    if role.status != "open":
        d.rationale.append(f"status={role.status}, not routed")
        return d
    # 1. Reskill/build before buy
    for (frm, to), (ramp, conf) in SKILL_ADJACENCY.items():
        if to == role.skill_id and bench[(frm, role.location)] > 0:
            if ramp <= role.start_window_weeks:
                d.channel, d.needs_sign_off = "reskill", "engine_lead_role"
                d.rationale.append(f"adjacent {frm} bench, ramp {ramp}w, conf {conf}")
                return d
            d.rationale.append(f"adjacent {frm} ramp {ramp}w exceeds window")
    # 2. Internal exact-skill move
    if bench[(role.skill_id, role.location)] > 0:
        d.channel, d.needs_sign_off = "internal", "engine_lead_role"
        d.rationale.append("exact-skill bench available")
        return d
    # 3. Contractor for short/spike demand
    if contractor_allowed and role.duration_months <= 6:
        d.channel, d.needs_sign_off = "contractor", "rp_lead_role"
        d.rationale.append(f"short duration {role.duration_months}mo, contractor rules pass")
        return d
    # 4. External hire only with affordability headroom
    if affordability_headroom > 0:
        d.channel, d.needs_sign_off = "external_hire", "rp_lead_role"
        d.rationale.append(f"affordability headroom {affordability_headroom} FTE")
        return d
    d.rationale.append("no bench, contractor rules fail, no affordability headroom")
    d.needs_sign_off = "finance_role"
    return d


def channel_mix(decisions: list[RouteDecision]) -> Counter:
    return Counter(d.channel for d in decisions)


if __name__ == "__main__":
    bench = Counter({("skill_java", "loc_sg"): 3, ("skill_oracle_fusion", "loc_sg"): 2})
    roles = [
        OpenRole("role_1", "acct_alpha", "rp_sap", "skill_sap_abap", "L7", "loc_sg", 45),
        OpenRole("role_2", "acct_beta", "rp_oracle", "skill_oracle_fusion", "L8", "loc_sg", 10),
        OpenRole("role_3", "acct_alpha", "rp_sap", "skill_sap_basis", "L7", "loc_sg", 95,
                 duration_months=3),
        OpenRole("role_4", "acct_gamma", "rp_sap", "skill_niche", "L9", "loc_sg", 120),
    ]
    decisions = [route(r, bench, affordability_headroom=0) for r in roles]
    for d in decisions:
        print(d)
    print("mix:", dict(channel_mix(decisions)))
    assert [d.channel for d in decisions] == ["reskill", "internal", "contractor", "unrouted"]
    print("OK")
