"""Betty Phase 3 — Pilot AO brief scaffold (synthetic only).

Pure-Python typed stubs. Pseudonymised refs only, no person names, no
payroll/comp fields. Brief drafts decisions; named owners sign off.
"AO" kept as-is from the proposal; recipient role confirmed at workshop.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date


@dataclass(frozen=True)
class SpineLine:
    """Option A composite key + Option B surrogate id stored from day one."""

    spine_line_id: str
    account_id: str
    rp: str
    skill_id: str
    month: str  # YYYY-MM
    demand_fte: float
    source: str = "synthetic-extract"
    extract_date: date = date(2027, 1, 8)
    owner_role: str = "RP owner"


@dataclass(frozen=True)
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float | None  # None when no matched base; never fake 0%
    exceptions: tuple[str, ...] = ()


def reconcile(name: str, left: list[SpineLine], right: list[SpineLine]) -> Reconciliation:
    """Join on rp + skill_id + month (+ account_id where present on both)."""
    def key(line: SpineLine) -> tuple[str, str, str, str]:
        return (line.rp, line.skill_id, line.month, line.account_id)

    right_by_key = {key(line): line for line in right}
    matched = unmatched = variance = 0.0
    exceptions: list[str] = []
    for line in left:
        other = right_by_key.get(key(line))
        if other is None:
            unmatched += line.demand_fte
            exceptions.append(f"unmatched {key(line)} owner={line.owner_role}")
        else:
            matched += line.demand_fte
            variance += line.demand_fte - other.demand_fte
    variance_pct = (variance / matched * 100.0) if matched else None
    return Reconciliation(name, matched, unmatched, variance_pct, tuple(exceptions))


@dataclass
class Brief:
    pilot_rps: tuple[str, ...]
    rule_register_version: str
    join_key_option: str = "A composite + B surrogate ids"
    reconciliations: list[Reconciliation] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)  # placeholder/stale carried through
    decisions_needed: list[str] = field(default_factory=list)

    def render(self) -> str:
        lines = [
            f"Pilot AO brief — RPs: {', '.join(self.pilot_rps)}",
            f"Join key: {self.join_key_option}; rules: {self.rule_register_version}",
        ]
        lines += [f"FLAG: {f}" for f in self.flags]
        for rec in self.reconciliations:
            var = "n/a" if rec.variance_pct is None else f"{rec.variance_pct:+.1f}%"
            lines.append(f"{rec.name}: matched={rec.matched_total:.1f} "
                         f"unmatched={rec.unmatched_total:.1f} variance={var}")
            lines += [f"  exception: {e}" for e in rec.exceptions]
        lines += [f"DECISION NEEDED (owner sign-off required): {d}"
                  for d in self.decisions_needed]
        return "\n".join(lines)


if __name__ == "__main__":
    ambition = [SpineLine("sp-1", "acct-syn-1", "RP-A", "skill-x", "2027-02", 50.0),
                SpineLine("sp-2", "acct-syn-2", "RP-B", "skill-y", "2027-02", 30.0)]
    atp = [SpineLine("sp-3", "acct-syn-1", "RP-A", "skill-x", "2027-02", 45.0)]
    brief = Brief(
        pilot_rps=("RP-A", "RP-B"),
        rule_register_version="synthetic-v0",
        reconciliations=[reconcile("account ambition -> RP line", ambition, atp)],
        flags=["Affordability PLACEHOLDER for RP-B (synthetic demo)"],
        decisions_needed=["RP-A skill-x 2027-02 ambition vs ATP gap"],
    )
    print(brief.render())
    assert brief.render() == brief.render()  # deterministic assembly
