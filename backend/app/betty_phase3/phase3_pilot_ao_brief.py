"""Betty Phase 3 — Pilot AO brief (synthetic only).

Deterministic brief assembly + three reconciliations + evidence pack.
Pseudonymised refs only, no person names, no payroll/comp fields.
Brief drafts decisions; named owners sign off; brief commits nothing.
"AO" kept as-is; recipient role to be confirmed at workshop.
"""

import hashlib
import logging
import math
import re
from dataclasses import dataclass, field
from datetime import date

logger = logging.getLogger(__name__)

_MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
FORBIDDEN_TOKENS = ("payroll", "compensation", "salary", "bonus")


@dataclass(frozen=True)
class SpineLine:
    """Option A composite key + Option B surrogate id stored from day one."""

    spine_line_id: str
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    source: str = "synthetic-extract"
    extract_date: date = date(2027, 1, 8)
    owner_role: str = "RP owner"
    quality: str = "real"  # real | placeholder | stale — carried through, flagged

    @property
    def key(self) -> tuple[str, str, str, str]:
        return (self.rp, self.skill_id, self.month, self.account_id)

    @property
    def row_hash(self) -> str:
        raw = "|".join(
            str(x) for x in (*self.key, self.demand_fte, self.source, self.extract_date.isoformat())
        )
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    def provenance(self) -> str:
        return (
            f"source={self.source} extract={self.extract_date.isoformat()} "
            f"owner={self.owner_role} row_hash={self.row_hash}"
        )


def validate_lines(lines: list[SpineLine], *, known_rps: set[str] | None = None) -> list[str]:
    problems, seen = [], set()
    for line in lines:
        if not _MONTH.match(line.month or ""):
            problems.append(f"{line.spine_line_id}: invalid month")
        if not math.isfinite(line.demand_fte) or line.demand_fte < 0:
            problems.append(f"{line.spine_line_id}: negative/non-finite demand")
        if known_rps is not None and line.rp not in known_rps:
            problems.append(f"{line.spine_line_id}: unmatched rp {line.rp}")
        if line.key in seen:
            problems.append(f"{line.spine_line_id}: duplicate join key {line.key}")
        seen.add(line.key)
        if line.quality not in ("real", "placeholder", "stale"):
            problems.append(f"{line.spine_line_id}: unknown quality {line.quality}")
    return problems


@dataclass(frozen=True)
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float | None  # matched only; None when no base, never fake 0%
    exceptions: tuple[str, ...] = ()


def reconcile(name: str, left: list[SpineLine], right: list[SpineLine]) -> Reconciliation:
    """Join on rp+skill_id+month+account_id; both sides' unmatched surfaced."""
    right_by_key = {line.key: line for line in right}
    matched = unmatched = variance = 0.0
    exceptions: list[str] = []
    matched_keys = set()
    for line in sorted(left, key=lambda line: line.key):  # deterministic order
        other = right_by_key.get(line.key)
        if other is None:
            unmatched += line.demand_fte
            exceptions.append(
                f"unmatched-left {line.key} fte={line.demand_fte:.1f} "
                f"owner={line.owner_role} {line.provenance()}"
            )
        else:
            matched_keys.add(line.key)
            matched += line.demand_fte
            variance += line.demand_fte - other.demand_fte
    for line in sorted(right, key=lambda line: line.key):
        if line.key not in matched_keys:
            unmatched += line.demand_fte
            exceptions.append(
                f"unmatched-right {line.key} fte={line.demand_fte:.1f} "
                f"owner={line.owner_role} {line.provenance()}"
            )
    return Reconciliation(
        name, matched, unmatched, variance / matched * 100.0 if matched else None, tuple(exceptions)
    )


@dataclass
class Brief:
    pilot_rps: tuple[str, ...]
    rule_register_version: str
    join_key_option: str = "A composite + B surrogate ids"
    reconciliations: list[Reconciliation] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)
    decisions_needed: list[str] = field(default_factory=list)
    lines: list[SpineLine] = field(default_factory=list)
    data_classification: str = "synthetic only — no client data"

    def render(self) -> str:
        out = [
            f"Pilot AO brief — RPs: {', '.join(self.pilot_rps)}",
            f"Join key: {self.join_key_option}; rules: {self.rule_register_version}",
            f"Data: {self.data_classification}",
            "Agents draft; named owners sign off — this brief commits nothing.",
        ]
        # Placeholder/stale flags in-brief, derived from lines + explicit flags.
        derived = [
            f"{line.rp} {line.skill_id} {line.month} {line.quality.upper()} ({line.provenance()})"
            for line in sorted(self.lines, key=lambda x: x.key)
            if line.quality != "real"
        ]
        out += [f"FLAG: {f}" for f in sorted(set(self.flags + derived))]
        for line in sorted(self.lines, key=lambda x: x.key):
            out.append(
                f"{line.rp} {line.skill_id} {line.month} "
                f"account={line.account_id} demand={line.demand_fte:.1f} "
                f"[{line.quality}] {line.provenance()}"
            )
        for rec in self.reconciliations:
            var = "n/a" if rec.variance_pct is None else f"{rec.variance_pct:+.1f}%"
            out.append(
                f"{rec.name}: matched={rec.matched_total:.1f} "
                f"unmatched={rec.unmatched_total:.1f} variance={var}"
            )
            out += [f"  exception: {e}" for e in rec.exceptions]
        out += [f"DECISION NEEDED (owner sign-off required): {d}" for d in self.decisions_needed]
        return "\n".join(out)

    def evidence_pack(self, input_files: list[str]) -> dict:
        body = self.render()
        return {
            "input_files": sorted(input_files),
            "brief_sha256": hashlib.sha256(body.encode()).hexdigest(),
            "rule_register_version": self.rule_register_version,
            "join_key_option": self.join_key_option,
            "reconciliations": [
                {
                    "name": r.name,
                    "matched": r.matched_total,
                    "unmatched": r.unmatched_total,
                    "variance_pct": r.variance_pct,
                    "exceptions": list(r.exceptions),
                }
                for r in self.reconciliations
            ],
            "sign_off_log": [],  # owners append; empty = nothing signed off
            "data_classification": self.data_classification,
        }


def assert_pseudonymised(text: str) -> None:
    lowered = text.lower()
    hits = [t for t in FORBIDDEN_TOKENS if t in lowered]
    if hits:
        raise ValueError(f"forbidden payroll/comp tokens in brief: {hits}")


def synthetic_brief() -> Brief:
    ambition = [
        SpineLine("sp-1", "acct-syn-1", "RP-A", "skill-x", "2027-02", 50.0, owner_role="CG Lead"),
        SpineLine(
            "sp-2",
            "acct-syn-2",
            "RP-B",
            "skill-y",
            "2027-02",
            30.0,
            owner_role="CG Lead",
            quality="placeholder",
        ),
    ]
    atp = [
        SpineLine("sp-3", "acct-syn-1", "RP-A", "skill-x", "2027-02", 45.0),
        SpineLine("sp-4", "acct-syn-9", "RP-A", "skill-z", "2027-02", 10.0),
    ]
    revenue = [
        SpineLine(
            "sp-5",
            "acct-syn-1",
            "RP-A",
            "skill-x",
            "2027-02",
            309.0,
            owner_role="TSC Lead + Finance",
        )
    ]
    capability = [
        SpineLine(
            "sp-6",
            "acct-syn-1",
            "RP-A",
            "skill-x",
            "2027-02",
            48.0,
            owner_role="Engine lead",
            quality="stale",
        )
    ]
    assert validate_lines(ambition, known_rps={"RP-A", "RP-B"}) == []
    assert validate_lines(atp, known_rps={"RP-A", "RP-B"}) == []
    return Brief(
        pilot_rps=("RP-A", "RP-B"),
        rule_register_version="synthetic-v0",
        lines=ambition,
        reconciliations=[
            reconcile("revenue -> official ATP submission", revenue, atp),
            reconcile("account ambition -> RP line", ambition, atp),
            reconcile("capability/skill demand -> RP line", capability, atp),
        ],
        decisions_needed=[
            "RP-A skill-x 2027-02 ambition vs ATP gap — owner: RP owner",
            "RP-B placeholder affordability — owner: TSC Lead + Finance",
        ],
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    brief = synthetic_brief()
    body = brief.render()
    assert body == synthetic_brief().render()  # deterministic re-run
    assert "PLACEHOLDER" in body and "commits nothing" in body
    assert "source=synthetic-extract" in body and "extract=2027-01-08" in body
    rec = brief.reconciliations[1]
    assert (
        abs(rec.matched_total - 50.0) < 1e-9 and abs(rec.unmatched_total - 40.0) < 1e-9
    )  # 30 left + 10 right
    assert (
        rec.variance_pct is not None and abs(rec.variance_pct - 10.0) < 1e-9
    )  # (50-45)/50 on matched only
    assert len(brief.reconciliations) == 3
    assert all(r.exceptions for r in brief.reconciliations)
    assert_pseudonymised(body)
    pack = brief.evidence_pack(["betty_ambition_synthetic.csv"])
    assert pack["sign_off_log"] == [] and len(pack["brief_sha256"]) == 64
    logger.info("%s", body)
    logger.info("evidence brief_sha256: %s", pack["brief_sha256"][:16])
    logger.info("ALL CHECKS PASSED")
