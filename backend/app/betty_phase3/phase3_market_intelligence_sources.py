"""Betty Phase 3 — Market Intelligence sources scaffold (synthetic only).

Pure-Python typed stubs. No client data, no secrets/credentials, no
person-level data. Unregistered source or unknown terms => synthetic-only.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from enum import Enum


class TermsStatus(Enum):
    CLEARED = "cleared"
    UNKNOWN = "unknown"  # blocked from real briefs
    PROHIBITED = "prohibited"


@dataclass(frozen=True)
class Source:
    source_id: str
    owner_role: str
    cadence_days: int
    freshness_sla_days: int
    terms: TermsStatus
    fields: tuple[str, ...] = ("rp", "skill_id", "month", "metric", "value")
    tier: int = 2  # 1 = highest trust; rule-based confidence input


@dataclass(frozen=True)
class Signal:
    signal_id: str
    source_id: str
    rp: str
    skill_id: str
    month: str  # YYYY-MM
    metric: str
    value: float
    unit: str
    extract_date: date
    provenance: str = "synthetic-extract"


@dataclass
class IngestResult:
    accepted: list[Signal] = field(default_factory=list)
    quarantined: list[tuple[Signal, str]] = field(default_factory=list)


def confidence(source: Source, signal: Signal, *, today: date,
               corroborating_sources: int = 0) -> float:
    """Rule-based 0..1: tier + freshness + corroboration. Not model-invented."""
    score = {1: 0.6, 2: 0.45, 3: 0.3}.get(source.tier, 0.3)
    age = (today - signal.extract_date).days
    if age <= source.freshness_sla_days:
        score += 0.25
    score += min(corroborating_sources, 3) * 0.05
    return round(min(score, 1.0), 3)


def ingest(signals: list[Signal], registry: dict[str, Source], *,
           today: date, known_rps: set[str], known_skills: set[str],
           real_brief: bool = False) -> IngestResult:
    result = IngestResult()
    seen: dict[tuple[str, str, str, str, str], Signal] = {}
    for sig in signals:
        source = registry.get(sig.source_id)
        if source is None:
            result.quarantined.append((sig, "unregistered source"))
            continue
        if real_brief and source.terms is not TermsStatus.CLEARED:
            result.quarantined.append((sig, "terms not cleared for real brief"))
            continue
        if sig.rp not in known_rps or sig.skill_id not in known_skills:
            result.quarantined.append((sig, "unmatched rp/skill_id"))
            continue
        if (today - sig.extract_date).days > source.freshness_sla_days:
            result.quarantined.append((sig, "stale beyond SLA"))
            continue
        key = (sig.source_id, sig.rp, sig.skill_id, sig.month, sig.metric)
        prior = seen.get(key)
        if prior is not None:
            reason = "duplicate" if prior.value == sig.value else "conflicting duplicate"
            result.quarantined.append((sig, reason))  # never silently averaged
            continue
        seen[key] = sig
        result.accepted.append(sig)
    return result


def brief_line(source: Source, signal: Signal, *, today: date) -> str:
    return (f"{signal.rp} {signal.skill_id} {signal.month} {signal.metric}="
            f"{signal.value}{signal.unit} (source={signal.source_id}, "
            f"extract={signal.extract_date.isoformat()}, "
            f"confidence={confidence(source, signal, today=today):.2f})")


if __name__ == "__main__":
    reg = {"synthetic-src-1": Source("synthetic-src-1", "TP&O", 30, 35,
                                     TermsStatus.CLEARED, tier=1)}
    sigs = [
        Signal("s1", "synthetic-src-1", "RP-A", "skill-x", "2027-02",
               "demand_index", 1.12, "x", date(2027, 1, 8)),
        Signal("s2", "synthetic-src-1", "RP-A", "skill-unknown", "2027-02",
               "demand_index", 0.9, "x", date(2027, 1, 8)),
    ]
    out = ingest(sigs, reg, today=date(2027, 1, 15),
                 known_rps={"RP-A", "RP-B"}, known_skills={"skill-x"})
    for s in out.accepted:
        print(brief_line(reg[s.source_id], s, today=date(2027, 1, 15)))
    print("quarantined:", [(s.signal_id, r) for s, r in out.quarantined])
