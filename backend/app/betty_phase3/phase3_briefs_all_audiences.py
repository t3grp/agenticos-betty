"""Betty Phase 3 - briefs for all audiences. Synthetic only.

One spine snapshot -> shared computed facts -> per-audience Markdown briefs.
Cross-brief consistency check: shared totals identical in every brief.
Briefs are drafts until owner sign-offs land in the decision log.
"""
from __future__ import annotations

from dataclasses import dataclass, field

AUDIENCES = {
    "rp_leads": ("External hire commitments", ["demand_vs_atp", "channel_mix", "ageing"]),
    "engine_leads": ("Reskilling/build commitments", ["reskill_pipeline", "channel_mix"]),
    "tsc_finance": ("Affordability", ["affordability", "variance"]),
    "cg_leads": ("Account ambition", ["demand_vs_atp", "exceptions"]),
    "scouts_connectors": ("Sourcing actions", ["ageing", "exceptions"]),
    "planning_lead": ("Spine integrity", ["variance", "exceptions"]),
}


@dataclass
class SpineFacts:
    """Shared facts computed once per cycle snapshot; never hand-edited."""
    load_id: str
    extract_date: str
    demand_fte: float
    atp_fte: float
    affordable_fte: float
    affordability_is_placeholder: bool = True
    channel_mix: dict[str, int] = field(default_factory=dict)
    ageing_bands: dict[str, int] = field(default_factory=dict)
    exceptions: list[dict] = field(default_factory=list)
    unmatched_join_pct: float = 0.0
    rule_set_version: str = "rules-v0.1"
    template_version: str = "brief-v0.1"

    @property
    def variance_pct(self) -> float:
        return 100.0 * (self.demand_fte - self.atp_fte) / max(abs(self.atp_fte), 1e-9)


def _section(name: str, f: SpineFacts) -> str:
    if name == "demand_vs_atp":
        return f"- Demand {f.demand_fte} FTE vs ATP {f.atp_fte} FTE (variance {f.variance_pct:.2f}%)"
    if name == "affordability":
        flag = " [PLACEHOLDER ratio - Finance extract pending]" if f.affordability_is_placeholder else ""
        return f"- Affordable {f.affordable_fte} FTE{flag}"
    if name == "channel_mix":
        return f"- Channel mix: {f.channel_mix}"
    if name == "reskill_pipeline":
        return f"- Reskill recommendations: {f.channel_mix.get('reskill', 0)}"
    if name == "ageing":
        return f"- Open-role ageing bands: {f.ageing_bands}"
    if name == "variance":
        return f"- Unmatched join {f.unmatched_join_pct:.1f}%; variance {f.variance_pct:.2f}%"
    if name == "exceptions":
        lines = [f"  - {e['key']}: delta {e['delta']} (owner {e['owner']})" for e in f.exceptions]
        return "- Exceptions:\n" + ("\n".join(lines) or "  - none")
    raise ValueError(name)


def render_brief(audience: str, f: SpineFacts, status: str = "draft") -> str:
    decision, sections = AUDIENCES[audience]
    warn = "\n> WARNING: unmatched join above tolerance.\n" if f.unmatched_join_pct > 5 else ""
    body = "\n".join(_section(s, f) for s in sections)
    return (f"# Brief: {audience} ({status})\n{warn}\nDecisions owned: {decision}\n\n"
            f"{body}\n\n---\nload_id={f.load_id} extract_date={f.extract_date} "
            f"rules={f.rule_set_version} template={f.template_version}\n"
            f"Shared totals: demand={f.demand_fte} atp={f.atp_fte}\n")


def check_consistency(briefs: dict[str, str], f: SpineFacts) -> list[str]:
    needle = f"Shared totals: demand={f.demand_fte} atp={f.atp_fte}"
    return [a for a, text in briefs.items() if needle not in text]


if __name__ == "__main__":
    facts = SpineFacts(
        load_id="load_synthetic_001", extract_date="2027-01-08",
        demand_fte=22, atp_fte=18, affordable_fte=18.3,
        channel_mix={"reskill": 1, "internal": 1, "contractor": 1, "unrouted": 1},
        ageing_bands={"0-29": 1, "30-59": 1, "60-89": 0, "90+": 2},
        exceptions=[{"key": "rp_sap/skill_unmapped/2027-02", "delta": 2,
                     "owner": "planning_lead_role"}],
        unmatched_join_pct=9.1,
    )
    briefs = {a: render_brief(a, facts) for a in AUDIENCES}
    for text in briefs.values():
        print(text)
    assert check_consistency(briefs, facts) == []
    assert "PLACEHOLDER" in briefs["tsc_finance"]
    print("OK")
