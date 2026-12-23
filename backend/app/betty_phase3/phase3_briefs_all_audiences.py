"""Betty Phase 3 - briefs for all audiences. Synthetic only.

One spine snapshot -> shared computed facts -> per-audience Markdown briefs.
Cross-brief consistency check: shared totals identical in every brief.
Briefs are drafts until owner sign-offs land in the decision log; a brief
never commits headcount, budget, or hires. Placeholder affordability and
stale/unmatched warnings are banners in every brief, never footnotes.
No person names, no payroll/comp data; booked reinventors are aggregates.
"""

import logging
import re
from dataclasses import dataclass, field
from datetime import date

logger = logging.getLogger(__name__)

AUDIENCES = {
    "rp_leads": ("External hire commitments", ["demand_vs_atp", "channel_mix", "ageing"]),
    "engine_leads": ("Reskilling/build commitments", ["reskill_pipeline", "channel_mix"]),
    "tsc_finance": ("Affordability", ["affordability", "variance"]),
    "cg_leads": ("Account ambition", ["demand_vs_atp", "exceptions"]),
    "scouts_connectors": ("Sourcing actions", ["ageing", "exceptions"]),
    "planning_lead": ("Spine integrity", ["variance", "exceptions"]),
}
UNMATCHED_TOLERANCE_PCT = 5.0
STALE_DAYS_MONTHLY = 35
DENYLISTED = ("salary", "compensation", "payroll", "person_name")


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
    source_system: str = "synthetic_spine"
    owner: str = "planning_lead_role"
    booked_by_channel: dict[str, int] = field(default_factory=dict)
    pending_sign_offs: list[dict] = field(default_factory=list)
    as_of: str = ""  # defaults to extract_date (fresh) when unset

    def __post_init__(self) -> None:
        if not self.load_id:
            raise ValueError("load_id is required (immutable snapshot per cycle)")
        date.fromisoformat(self.extract_date)  # raises on bad date
        for label, value in (
            ("demand_fte", self.demand_fte),
            ("atp_fte", self.atp_fte),
            ("affordable_fte", self.affordable_fte),
        ):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
                raise ValueError(f"{label} must be a non-negative number")
        if not (0 <= self.unmatched_join_pct <= 100):
            raise ValueError("unmatched_join_pct must be within 0-100")
        for exc in self.exceptions:
            if not exc.get("owner"):
                raise ValueError(f"exception without owner: {exc!r}")
        if not self.as_of:
            self.as_of = self.extract_date
        date.fromisoformat(self.as_of)

    @property
    def variance_pct(self) -> float:
        return 100.0 * (self.demand_fte - self.atp_fte) / max(abs(self.atp_fte), 1e-9)

    @property
    def headroom_fte(self) -> float:
        return round(self.affordable_fte - self.atp_fte, 4)

    @property
    def extract_age_days(self) -> int:
        return (date.fromisoformat(self.as_of) - date.fromisoformat(self.extract_date)).days

    @property
    def is_stale(self) -> bool:
        return self.extract_age_days > STALE_DAYS_MONTHLY

    def warnings(self) -> list[str]:
        out = []
        if self.unmatched_join_pct > UNMATCHED_TOLERANCE_PCT:
            out.append(
                f"unmatched join {self.unmatched_join_pct:.1f}% above "
                f"{UNMATCHED_TOLERANCE_PCT:.0f}% tolerance"
            )
        if self.is_stale:
            out.append(
                f"stale extract: {self.extract_age_days} days old (>{STALE_DAYS_MONTHLY} monthly)"
            )
        if self.affordability_is_placeholder:
            out.append("PLACEHOLDER affordability ratio - Finance extract pending")
        return out


def _prov(f: SpineFacts) -> str:
    return f"(source={f.source_system}, extract_date={f.extract_date}, owner={f.owner})"


def _section(name: str, f: SpineFacts) -> str:
    if name == "demand_vs_atp":
        return (
            f"- Demand {f.demand_fte} FTE vs ATP {f.atp_fte} FTE "
            f"(variance {f.variance_pct:.2f}%) {_prov(f)}"
        )
    if name == "affordability":
        flag = (
            " [PLACEHOLDER ratio - Finance extract pending]"
            if f.affordability_is_placeholder
            else ""
        )
        breach = " BREACH: ATP exceeds affordable" if f.headroom_fte < 0 else ""
        return (
            f"- Affordable {f.affordable_fte} FTE{flag}; headroom "
            f"{f.headroom_fte} FTE{breach} {_prov(f)}"
        )
    if name == "channel_mix":
        mix = dict(sorted(f.channel_mix.items()))
        return f"- Channel mix: {mix} {_prov(f)}"
    if name == "reskill_pipeline":
        routed = sum(v for k, v in f.channel_mix.items() if k != "unrouted")
        compliant = sum(f.channel_mix.get(k, 0) for k in ("reskill", "internal", "contractor"))
        pct = round(100.0 * compliant / routed, 1) if routed else 0.0
        return (
            f"- Reskill recommendations: {f.channel_mix.get('reskill', 0)}; "
            f"reskill-before-buy compliance {pct}%; booked by channel "
            f"(aggregate): {dict(sorted(f.booked_by_channel.items()))} {_prov(f)}"
        )
    if name == "ageing":
        bands = {b: f.ageing_bands.get(b, 0) for b in ("0-29", "30-59", "60-89", "90+")}
        return f"- Open-role ageing bands: {bands} {_prov(f)}"
    if name == "variance":
        return (
            f"- Unmatched join {f.unmatched_join_pct:.1f}%; variance "
            f"{f.variance_pct:.2f}% {_prov(f)}"
        )
    if name == "exceptions":
        top = sorted(f.exceptions, key=lambda e: -abs(e.get("delta", 0)))[:5]
        lines = [f"  - {e['key']}: delta {e['delta']} (owner {e['owner']})" for e in top]
        return "- Exceptions (top by |delta|):\n" + ("\n".join(lines) or "  - none")
    raise ValueError(name)


def render_brief(
    audience: str, f: SpineFacts, status: str = "draft", decision_entries: list[dict] | None = None
) -> str:
    if audience not in AUDIENCES:
        raise ValueError(f"unknown audience: {audience}")
    if status not in {"draft", "issued"}:
        raise ValueError(f"invalid status: {status!r}")
    decision, sections = AUDIENCES[audience]
    warn = "".join(f"\n> WARNING: {w}.\n" for w in f.warnings())
    body = "\n".join(_section(s, f) for s in sections)
    pending = (
        "\n".join(
            f"  - {p['owner_role']}: {p['subject']} (due {p.get('due', 'unscheduled')})"
            for p in f.pending_sign_offs
        )
        or "  - none"
    )
    logged = (
        "\n".join(
            f"  - {e['owner_role']} sign_off={e['sign_off']} at {e['timestamp']}: {e['rationale']}"
            for e in (decision_entries or [])
        )
        or "  - none"
    )
    text = (
        f"# Brief: {audience} ({status})\n{warn}\nDecisions owned: {decision}\n\n"
        f"{body}\n\nPending sign-offs:\n{pending}\n\n"
        f"Decision log since last brief:\n{logged}\n\n---\n"
        f"load_id={f.load_id} extract_date={f.extract_date} "
        f"rules={f.rule_set_version} template={f.template_version}\n"
        f"Shared totals: demand={f.demand_fte} atp={f.atp_fte}\n"
        f"Agents draft; named owners sign off. This brief commits nothing.\n"
    )
    lowered = text.lower()
    leaked = [w for w in DENYLISTED if re.search(rf"\b{w}\b", lowered)]
    if leaked:
        raise ValueError(f"denylisted content in brief: {leaked}")
    return text


def render_all(
    f: SpineFacts, status: str = "draft", decision_entries: list[dict] | None = None
) -> dict[str, str]:
    return {a: render_brief(a, f, status, decision_entries) for a in AUDIENCES}


def check_consistency(briefs: dict[str, str], f: SpineFacts) -> list[str]:
    """Audiences whose brief is missing or carries different shared totals."""
    needle = f"Shared totals: demand={f.demand_fte} atp={f.atp_fte}"
    bad = [a for a, text in briefs.items() if needle not in text]
    bad += [a for a in AUDIENCES if a not in briefs]
    return sorted(set(bad))


@dataclass
class BriefCycle:
    """draft -> issued only when every pending sign-off is recorded."""

    facts: SpineFacts
    status: str = "draft"
    decision_log: list[dict] = field(default_factory=list)

    def sign_off(self, *, owner_role: str, subject: str, timestamp: str, rationale: str) -> dict:
        if not owner_role or not rationale:
            raise ValueError("owner_role and rationale are required")
        entry = {
            "seq": len(self.decision_log) + 1,
            "owner_role": owner_role,
            "subject": subject,
            "sign_off": True,
            "timestamp": timestamp,
            "rationale": rationale,
        }
        self.decision_log.append(entry)
        self.facts.pending_sign_offs = [
            p
            for p in self.facts.pending_sign_offs
            if not (p["owner_role"] == owner_role and p["subject"] == subject)
        ]
        return entry

    def issue(self, *, timestamp: str) -> dict[str, str]:
        if self.facts.pending_sign_offs:
            raise ValueError(f"cannot issue with pending sign-offs: {self.facts.pending_sign_offs}")
        self.status = "issued"
        self.decision_log.append(
            {
                "seq": len(self.decision_log) + 1,
                "owner_role": "planning_lead_role",
                "subject": "brief issued",
                "sign_off": True,
                "timestamp": timestamp,
                "rationale": f"all sign-offs recorded for {self.facts.load_id}",
            }
        )
        return render_all(self.facts, "issued", self.decision_log)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    facts = SpineFacts(
        load_id="load_synthetic_001",
        extract_date="2027-01-08",
        as_of="2027-01-10",
        demand_fte=22,
        atp_fte=18,
        affordable_fte=18.3,
        channel_mix={"reskill": 1, "internal": 1, "contractor": 1, "unrouted": 1},
        ageing_bands={"0-29": 1, "30-59": 1, "60-89": 0, "90+": 2},
        exceptions=[
            {"key": "rp_sap/skill_unmapped/2027-02", "delta": 2, "owner": "planning_lead_role"}
        ],
        unmatched_join_pct=9.1,
        booked_by_channel={"reskill": 1, "internal": 1},
        pending_sign_offs=[
            {"owner_role": "rp_lead_role", "subject": "buy decisions", "due": "2027-01-15"}
        ],
    )
    briefs = render_all(facts)
    for text in briefs.values():
        logger.info("%s", text)
    assert len(briefs) == 6 and check_consistency(briefs, facts) == []
    # Placeholder + unmatched warnings appear in EVERY brief, not just Finance.
    assert all("PLACEHOLDER" in t and "WARNING" in t for t in briefs.values())
    assert "planning_lead_role" in briefs["cg_leads"]  # exception owner shown
    # Tampered/missing briefs are caught by the consistency check.
    tampered = dict(briefs, rp_leads=briefs["rp_leads"].replace("demand=22", "demand=99"))
    assert check_consistency(tampered, facts) == ["rp_leads"]
    # Stale extract adds a banner; fresh one does not.
    stale = SpineFacts(
        load_id="load_synthetic_002",
        extract_date="2026-11-01",
        as_of="2027-01-10",
        demand_fte=1,
        atp_fte=1,
        affordable_fte=1,
        affordability_is_placeholder=False,
    )
    assert "stale extract" in render_brief("planning_lead", stale)
    # Draft -> issued is blocked until sign-offs land, then logged.
    cycle = BriefCycle(facts)
    try:
        cycle.issue(timestamp="2027-01-10T00:00:00Z")
        raise AssertionError("issued with pending sign-offs")
    except ValueError:
        pass
    cycle.sign_off(
        owner_role="rp_lead_role",
        subject="buy decisions",
        timestamp="2027-01-10T00:00:00Z",
        rationale="synthetic review",
    )
    issued = cycle.issue(timestamp="2027-01-10T01:00:00Z")
    assert all("(issued)" in t for t in issued.values())
    assert cycle.decision_log[-1]["subject"] == "brief issued"
    logger.info("OK")
