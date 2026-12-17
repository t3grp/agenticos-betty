"""Quarterly 5B execution views — scaffold. Synthetic data only, stdlib only.
Spec: ../specs/phase3-quarterly-5b-execution-views.md
Channel labels are config; defaults are placeholders pending workshop taxonomy.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from statistics import median

CHANNELS = ("build", "buy", "borrow", "bot", "bridge")  # TBD: canonical 5B labels

def quarter_of(month: str, fiscal_offset: int = 0) -> str:
    y, m = int(month[:4]), int(month[5:7])
    m2 = m - fiscal_offset
    if m2 <= 0:
        m2 += 12; y -= 1
    return f"{y}Q{(m2 - 1) // 3 + 1}"

@dataclass
class AmbitionLine:
    account_id: str; rp: str; skill_id: str; month: str
    demand_fte: float; delivery_mix: dict  # channel -> share, must sum to 1

@dataclass
class AtpLine:
    rp: str; skill_id: str; month: str; atp_fte: float; official: bool

@dataclass
class Role:
    role_id: str; account_id: str; rp: str; skill_id: str; month: str
    channel: str; ageing_days: int; status: str  # open|filled|cancelled

@dataclass
class View:
    channels: tuple = CHANNELS
    exceptions: list = field(default_factory=list)

    def build(self, ambition, atp, roles, quarter):
        self.exceptions = []
        rows = {}
        def row(rp, skill, ch):
            return rows.setdefault((rp, skill, ch), dict(
                quarter=quarter, rp=rp, skill_id=skill, channel=ch,
                planned_fte=0.0, atp_fte=0.0, draft_atp_fte=0.0,
                open_roles=0, booked_fte=0.0, ageing=[], unmatched_fte=0.0))
        for a in ambition:
            if quarter_of(a.month) != quarter:
                continue
            if abs(sum(a.delivery_mix.values()) - 1.0) > 0.001:
                self.exceptions.append(("BAD_DELIVERY_MIX", a.account_id, a.skill_id))
                continue
            for ch, share in a.delivery_mix.items():
                if ch not in self.channels:
                    self.exceptions.append(("UNKNOWN_CHANNEL", a.account_id, ch))
                    continue
                row(a.rp, a.skill_id, ch)["planned_fte"] += a.demand_fte * share
        # ATP has no channel grain: attribute to a synthetic 'unallocated' bucket
        # per rp/skill rather than inventing a channel split.
        for t in atp:
            if quarter_of(t.month) != quarter:
                continue
            r = row(t.rp, t.skill_id, "unallocated")
            r["atp_fte" if t.official else "draft_atp_fte"] += t.atp_fte
        for role in roles:
            if quarter_of(role.month) != quarter or role.status == "cancelled":
                continue
            if role.channel not in self.channels:
                self.exceptions.append(("UNKNOWN_CHANNEL", role.role_id, role.channel))
                continue
            r = row(role.rp, role.skill_id, role.channel)
            if role.status == "open":
                r["open_roles"] += 1; r["ageing"].append(role.ageing_days)
                if role.ageing_days > 60:
                    self.exceptions.append(("STALE_ROLE", role.role_id, role.ageing_days))
            elif role.status == "filled":
                r["booked_fte"] += 1.0
        out = []
        for r in rows.values():
            r = dict(r)
            r["median_ageing_days"] = median(r.pop("ageing")) if r.get("ageing") else None
            r.pop("ageing", None)
            r["variance_fte"] = round(r["booked_fte"] - r["planned_fte"], 3)
            r["variance_pct"] = (round(100 * r["variance_fte"] / r["planned_fte"], 1)
                                 if r["planned_fte"] else None)
            out.append(r)
        return sorted(out, key=lambda r: (r["rp"], r["skill_id"], r["channel"]))

def synthetic():
    ambition = [
        AmbitionLine("ACC-001", "RP-A", "SK-1", "2027-01", 10.0, {"build": .6, "buy": .4}),
        AmbitionLine("ACC-002", "RP-A", "SK-1", "2027-02", 5.0, {"borrow": 1.0}),
        AmbitionLine("ACC-003", "RP-B", "SK-2", "2027-01", 4.0, {"build": .5}),  # bad mix
    ]
    atp = [AtpLine("RP-A", "SK-1", "2027-01", 12.0, True),
           AtpLine("RP-A", "SK-1", "2027-02", 99.0, False)]  # draft must not count
    roles = [Role("R1", "ACC-001", "RP-A", "SK-1", "2027-01", "buy", 20, "filled"),
             Role("R2", "ACC-001", "RP-A", "SK-1", "2027-01", "buy", 75, "open"),
             Role("R3", "ACC-002", "RP-A", "SK-1", "2027-02", "borrow", 10, "cancelled")]
    return ambition, atp, roles

if __name__ == "__main__":
    v = View(); rows = v.build(*synthetic(), "2027Q1")
    by = {(r["rp"], r["channel"]): r for r in rows}
    assert by[("RP-A", "build")]["planned_fte"] == 6.0
    assert by[("RP-A", "unallocated")]["atp_fte"] == 12.0
    assert by[("RP-A", "unallocated")]["draft_atp_fte"] == 99.0
    assert by[("RP-A", "buy")]["booked_fte"] == 1.0 and by[("RP-A", "buy")]["open_roles"] == 1
    assert ("BAD_DELIVERY_MIX", "ACC-003", "SK-2") in v.exceptions
    assert any(e[0] == "STALE_ROLE" for e in v.exceptions)
    for r in rows: print(r)
    print("exceptions:", v.exceptions); print("OK")
