"""Betty Phase 3 — Market Intelligence sources (synthetic only).

Source registry + ingestion contract. No client data, secrets/credentials,
or person-level data. Unregistered source / schema drift / unknown terms
are rejected or quarantined; a signal never commits headcount/budget/hires.
Agents draft; named owners sign off.
"""

import hashlib
import logging
import math
import re
from dataclasses import dataclass, field
from datetime import date
from enum import Enum

logger = logging.getLogger(__name__)

_MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
FORBIDDEN_FIELDS = frozenset(
    {
        "payroll",
        "compensation",
        "salary",
        "bonus",
        "person_name",
        "email",
        "api_key",
        "password",
        "token",
    }
)


class TermsStatus(Enum):
    CLEARED = "cleared"
    UNKNOWN = "unknown"  # synthetic-only; blocked from real briefs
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
    taxonomy_version: str = "synthetic-v0"  # mapping owned by TP&O role

    def __post_init__(self) -> None:
        if not self.source_id.strip() or not self.owner_role.strip():
            raise ValueError("source_id and owner_role required")
        if self.cadence_days <= 0 or self.freshness_sla_days < 0 or self.tier not in (1, 2, 3):
            raise ValueError("cadence>0, freshness>=0, tier in 1..3 required")
        bad = FORBIDDEN_FIELDS.intersection(f.lower() for f in self.fields)
        if bad:
            raise ValueError(f"forbidden fields declared: {sorted(bad)}")


@dataclass(frozen=True)
class Signal:
    signal_id: str
    source_id: str
    rp: str
    skill_id: str
    month: str
    metric: str
    value: float
    unit: str
    extract_date: date
    provenance: str = "synthetic-extract"
    exception_owner_role: str = "TP&O"

    @property
    def row_hash(self) -> str:
        raw = "|".join(
            str(x)
            for x in (
                self.signal_id,
                self.source_id,
                self.rp,
                self.skill_id,
                self.month,
                self.metric,
                self.value,
                self.extract_date.isoformat(),
            )
        )
        return hashlib.sha256(raw.encode()).hexdigest()[:16]


@dataclass
class IngestResult:
    accepted: list[Signal] = field(default_factory=list)
    quarantined: list[tuple[Signal, str]] = field(default_factory=list)
    received: int = 0

    def exception_report(self) -> dict:
        unmatched = sum(1 for _, r in self.quarantined if "unmatched" in r)
        stale = sorted({s.source_id for s, r in self.quarantined if "stale" in r})
        return {
            "received": self.received,
            "accepted": len(self.accepted),
            "quarantined": len(self.quarantined),
            "unmatched_pct": round(100 * unmatched / self.received, 2) if self.received else 0.0,
            "stale_sources": stale,
            "exceptions": [(s.signal_id, r, s.exception_owner_role) for s, r in self.quarantined],
        }


def validate_schema(source: Source, columns: list[str]) -> None:
    """Schema drift / forbidden columns reject the file; no best-effort parse."""
    bad = FORBIDDEN_FIELDS.intersection(c.strip().lower() for c in columns)
    if bad:
        raise ValueError(f"forbidden columns present: {sorted(bad)}")
    if tuple(columns) != source.fields:
        raise ValueError(
            f"schema drift for {source.source_id}: expected {source.fields}, got {tuple(columns)}"
        )


def confidence(
    source: Source, signal: Signal, *, today: date, corroborating_sources: int = 0
) -> float:
    """Explicit rule-based 0..1: tier + freshness + corroboration."""
    score = {1: 0.6, 2: 0.45, 3: 0.3}[source.tier]
    if 0 <= (today - signal.extract_date).days <= source.freshness_sla_days:
        score += 0.25
    score += min(max(corroborating_sources, 0), 3) * 0.05
    return round(min(score, 1.0), 3)


def corroboration_counts(signals: list[Signal]) -> dict[str, int]:
    """Per signal_id: other distinct sources reporting same rp/skill/month/metric."""
    by_key: dict[tuple, set[str]] = {}
    for s in signals:
        by_key.setdefault((s.rp, s.skill_id, s.month, s.metric), set()).add(s.source_id)
    return {s.signal_id: len(by_key[(s.rp, s.skill_id, s.month, s.metric)]) - 1 for s in signals}


def ingest(
    signals: list[Signal],
    registry: dict[str, Source],
    *,
    today: date,
    known_rps: set[str],
    known_skills: set[str],
    real_brief: bool = False,
) -> IngestResult:
    result = IngestResult(received=len(signals))
    seen: dict[tuple, Signal] = {}
    for sig in signals:  # input order preserved => deterministic dedup
        source = registry.get(sig.source_id)
        reason = None
        if source is None:
            reason = "unregistered source"
        elif source.terms is TermsStatus.PROHIBITED:
            reason = "terms prohibited"
        elif real_brief and source.terms is not TermsStatus.CLEARED:
            reason = "terms not cleared for real brief (synthetic-only)"
        elif not _MONTH.match(sig.month or "") or not math.isfinite(sig.value):
            reason = "invalid month or non-finite value"
        elif sig.rp not in known_rps or sig.skill_id not in known_skills:
            reason = "unmatched rp/skill_id"
        elif sig.extract_date > today:
            reason = "extract_date in future"
        elif (today - sig.extract_date).days > source.freshness_sla_days:
            reason = "stale beyond SLA"
        if reason:
            result.quarantined.append((sig, reason))
            continue
        key = (sig.source_id, sig.rp, sig.skill_id, sig.month, sig.metric)
        prior = seen.get(key)
        if prior is not None:
            result.quarantined.append(
                (
                    sig,
                    "duplicate"
                    if prior.value == sig.value
                    else "conflicting duplicate — escalate, not averaged",
                )
            )
            continue
        seen[key] = sig
        result.accepted.append(sig)
    return result


def brief_line(
    source: Source, signal: Signal, *, today: date, corroborating_sources: int = 0
) -> str:
    """Every figure cited: source_id + extract_date + confidence + hash."""
    if source.source_id != signal.source_id:
        raise ValueError("signal/source mismatch — unattributed figure refused")
    stale = (today - signal.extract_date).days > source.freshness_sla_days
    return (
        f"{signal.rp} {signal.skill_id} {signal.month} {signal.metric}="
        f"{signal.value}{signal.unit} (source={signal.source_id}, "
        f"extract={signal.extract_date.isoformat()}, "
        f"confidence={confidence(source, signal, today=today, corroborating_sources=corroborating_sources):.2f}, "
        f"row_hash={signal.row_hash}{' STALE' if stale else ''})"
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    today = date(2027, 1, 15)
    reg = {
        "synthetic-src-1": Source("synthetic-src-1", "TP&O", 30, 35, TermsStatus.CLEARED, tier=1),
        "synthetic-src-2": Source("synthetic-src-2", "TP&O", 30, 35, TermsStatus.UNKNOWN, tier=2),
    }
    validate_schema(reg["synthetic-src-1"], list(reg["synthetic-src-1"].fields))
    try:
        validate_schema(reg["synthetic-src-1"], ["rp", "salary"])
        raise AssertionError("schema drift not rejected")
    except ValueError:
        pass
    d = date(2027, 1, 8)
    sigs = [
        Signal("s1", "synthetic-src-1", "RP-A", "skill-x", "2027-02", "demand_index", 1.12, "x", d),
        Signal(
            "s2", "synthetic-src-1", "RP-A", "skill-unknown", "2027-02", "demand_index", 0.9, "x", d
        ),
        Signal(
            "s3", "synthetic-src-1", "RP-A", "skill-x", "2027-02", "demand_index", 1.12, "x", d
        ),  # dup
        Signal(
            "s4", "synthetic-src-1", "RP-A", "skill-x", "2027-02", "demand_index", 1.30, "x", d
        ),  # conflict
        Signal(
            "s5",
            "synthetic-src-1",
            "RP-B",
            "skill-x",
            "2027-02",
            "demand_index",
            1.0,
            "x",
            date(2026, 11, 1),
        ),  # stale
        Signal("s6", "unregistered", "RP-A", "skill-x", "2027-02", "demand_index", 1.0, "x", d),
        Signal("s7", "synthetic-src-2", "RP-A", "skill-x", "2027-02", "demand_index", 1.10, "x", d),
    ]
    out = ingest(
        sigs,
        reg,
        today=today,
        known_rps={"RP-A", "RP-B"},
        known_skills={"skill-x"},
        real_brief=True,
    )
    assert [s.signal_id for s in out.accepted] == ["s1"], out.exception_report()
    reasons = {s.signal_id: r for s, r in out.quarantined}
    assert "unmatched" in reasons["s2"] and reasons["s3"] == "duplicate"
    assert "conflicting" in reasons["s4"] and "stale" in reasons["s5"]
    assert reasons["s6"] == "unregistered source" and "terms" in reasons["s7"]
    # Synthetic-only mode accepts unknown-terms source, still labelled by registry.
    synth = ingest(
        [sigs[-1]], reg, today=today, known_rps={"RP-A"}, known_skills={"skill-x"}, real_brief=False
    )
    assert len(synth.accepted) == 1
    corr = corroboration_counts(out.accepted + synth.accepted)
    assert corr["s1"] == 1
    line = brief_line(
        reg["synthetic-src-1"], out.accepted[0], today=today, corroborating_sources=corr["s1"]
    )
    assert "source=synthetic-src-1" in line and "extract=2027-01-08" in line
    logger.info("%s", line)
    logger.info("exceptions: %s", out.exception_report())
    logger.info("ALL CHECKS PASSED")
