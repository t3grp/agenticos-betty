"""Betty Phase 3 — Affordability (synthetic only).

Deterministic pure-Python implementation. No client data, secrets, or
payroll/compensation fields. Agents draft; named owners sign off.
Missing revenue extract => explicit placeholder flag on every brief line.
"""

import hashlib
import logging
import math
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from enum import Enum

logger = logging.getLogger(__name__)

FORBIDDEN_COLUMNS = frozenset({"payroll", "compensation", "salary", "bonus", "pay", "comp"})
REQUIRED_COLUMNS = (
    "rp",
    "month",
    "revenue",
    "revenue_growth_rate",
    "headcount_baseline",
    "extract_date",
)
_MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class DataQuality(Enum):
    REAL = "real"
    PLACEHOLDER = "placeholder"
    QUARANTINED = "quarantined"


@dataclass(frozen=True)
class AffordabilityParams:
    """Versioned rule parameters; rules sprint owns/confirms the values."""

    cap_ratio: float = 1.0 / 3.0  # ~1/3 of revenue growth; confirm in sprint
    version: str = "synthetic-v0"
    stale_after_days: int = 35

    def __post_init__(self) -> None:
        if not math.isfinite(self.cap_ratio) or not 0 <= self.cap_ratio <= 1:
            raise ValueError("cap_ratio must be finite and in [0, 1]")
        if not self.version.strip() or self.stale_after_days < 0:
            raise ValueError("version required; stale_after_days must be >= 0")


@dataclass(frozen=True)
class RevenueLine:
    rp: str
    month: str  # YYYY-MM
    revenue: float
    revenue_growth_rate: float
    headcount_baseline: float
    extract_date: date
    source: str = "synthetic-extract"
    owner_role: str = "TSC Lead + Finance"

    @property
    def row_hash(self) -> str:
        raw = "|".join(
            str(x)
            for x in (
                self.rp,
                self.month,
                self.revenue,
                self.revenue_growth_rate,
                self.headcount_baseline,
                self.extract_date.isoformat(),
                self.source,
            )
        )
        return hashlib.sha256(raw.encode()).hexdigest()[:16]


@dataclass(frozen=True)
class AffordableLine:
    rp: str
    month: str
    headcount_cap: float
    affordable_fte: float
    quality: DataQuality
    params_version: str
    note: str = ""
    provenance: str = ""  # source file/extract + row hash, or placeholder origin


@dataclass
class IngestResult:
    accepted: list[RevenueLine] = field(default_factory=list)
    quarantined: list[tuple[dict, str]] = field(default_factory=list)
    received: int = 0

    @property
    def exception_report(self) -> dict:
        return {
            "received": self.received,
            "accepted": len(self.accepted),
            "quarantined": len(self.quarantined),
            "unmatched_pct": round(100 * len(self.quarantined) / self.received, 2)
            if self.received
            else 0.0,
            "exceptions": [(r.get("rp"), r.get("month"), why) for r, why in self.quarantined],
        }


def reject_forbidden_columns(columns: list[str]) -> None:
    bad = FORBIDDEN_COLUMNS.intersection(c.strip().lower() for c in columns)
    if bad:
        raise ValueError(f"forbidden payroll/comp columns present: {sorted(bad)}")


def _validate_key(rp: str, month: str, known_rps: set[str] | None) -> str | None:
    if not rp or not rp.strip():
        return "missing rp"
    if known_rps is not None and rp not in known_rps:
        return "unmatched rp"
    if not _MONTH.match(month or ""):
        return "invalid month (want YYYY-MM)"
    return None


def ingest_extract(
    rows: list[dict],
    *,
    today: date,
    known_rps: set[str] | None = None,
    params: AffordabilityParams = AffordabilityParams(),
    source_file: str = "betty_revenue_synthetic.csv",
) -> IngestResult:
    """Validate an extract. Forbidden/missing columns reject the whole file;
    bad rows are quarantined with reasons, never silently coerced."""
    result = IngestResult(received=len(rows))
    if rows:
        cols = list(rows[0].keys())
        reject_forbidden_columns(cols)
        missing = [c for c in REQUIRED_COLUMNS if c not in cols]
        if missing:
            raise ValueError(f"missing required columns: {missing}")
    seen: set[tuple[str, str]] = set()
    for row in rows:
        rp, month = str(row.get("rp", "")), str(row.get("month", ""))
        problem = _validate_key(rp, month, known_rps)
        if problem is None and (rp, month) in seen:
            problem = "duplicate rp/month key"
        seen.add((rp, month))
        try:
            revenue = float(row["revenue"])
            growth = float(row["revenue_growth_rate"])
            baseline = float(row["headcount_baseline"])
            extract = date.fromisoformat(str(row["extract_date"]))
        except KeyError, TypeError, ValueError:
            problem = problem or "unparseable numeric/date field"
            result.quarantined.append((row, problem))
            continue
        if not all(math.isfinite(v) for v in (revenue, growth, baseline)):
            problem = problem or "non-finite value"
        elif revenue < 0 or baseline < 0:
            problem = problem or "negative revenue/baseline"
        elif (today - extract).days > params.stale_after_days:
            problem = problem or f"stale extract >{params.stale_after_days} days"
        elif extract > today:
            problem = problem or "extract_date in future"
        if problem:
            result.quarantined.append((row, problem))
            continue
        result.accepted.append(
            RevenueLine(rp, month, revenue, growth, baseline, extract, source=source_file)
        )
    return result


def affordable_line(
    line: RevenueLine | None,
    *,
    rp: str,
    month: str,
    today: date,
    params: AffordabilityParams = AffordabilityParams(),
    placeholder_growth_rate: float = 0.0,
    placeholder_baseline: float = 0.0,
) -> AffordableLine:
    """Affordable FTE = baseline * (1 + cap_ratio * growth), floored at 0.
    Negative growth therefore reduces the cap (rules-sprint to confirm)."""
    if problem := _validate_key(rp, month, None):
        raise ValueError(problem)
    if line is None:
        cap = max(0.0, placeholder_baseline * (1.0 + params.cap_ratio * placeholder_growth_rate))
        return AffordableLine(
            rp,
            month,
            cap,
            cap,
            DataQuality.PLACEHOLDER,
            params.version,
            "PLACEHOLDER: revenue extract missing — not a real ratio",
            provenance="placeholder (no extract)",
        )
    if (line.rp, line.month) != (rp, month):
        return AffordableLine(
            rp,
            month,
            0.0,
            0.0,
            DataQuality.QUARANTINED,
            params.version,
            "unmatched rp/month quarantined",
            provenance=f"{line.source}#{line.row_hash}",
        )
    if line.revenue < 0 or line.headcount_baseline < 0:
        return AffordableLine(
            rp,
            month,
            0.0,
            0.0,
            DataQuality.QUARANTINED,
            params.version,
            "negative revenue/baseline quarantined",
            provenance=f"{line.source}#{line.row_hash}",
        )
    if (today - line.extract_date).days > params.stale_after_days:
        return AffordableLine(
            rp,
            month,
            0.0,
            0.0,
            DataQuality.QUARANTINED,
            params.version,
            "stale extract quarantined",
            provenance=f"{line.source}#{line.row_hash}",
        )
    cap = max(0.0, line.headcount_baseline * (1.0 + params.cap_ratio * line.revenue_growth_rate))
    return AffordableLine(
        rp,
        month,
        cap,
        cap,
        DataQuality.REAL,
        params.version,
        provenance=f"{line.source} extract={line.extract_date} "
        f"row_hash={line.row_hash} owner={line.owner_role}",
    )


def headroom(affordable: AffordableLine, demand_fte: float) -> float:
    return affordable.affordable_fte - demand_fte


def brief_line(
    affordable: AffordableLine,
    demand_fte: float | None = None,
    *,
    ambition_fte: float | None = None,
    atp_fte: float | None = None,
) -> str:
    """Ambition and official-ATP headroom shown separately when supplied."""
    flag = {"placeholder": " [PLACEHOLDER]", "quarantined": " [QUARANTINED]", "real": ""}[
        affordable.quality.value
    ]
    parts = [f"{affordable.rp} {affordable.month}: affordable={affordable.affordable_fte:.1f}"]
    if ambition_fte is not None:
        parts.append(
            f"ambition={ambition_fte:.1f} "
            f"headroom_vs_ambition={headroom(affordable, ambition_fte):+.1f}"
        )
    if atp_fte is not None:
        parts.append(f"atp={atp_fte:.1f} headroom_vs_atp={headroom(affordable, atp_fte):+.1f}")
    if ambition_fte is None and atp_fte is None and demand_fte is not None:
        parts.append(f"demand={demand_fte:.1f} headroom={headroom(affordable, demand_fte):+.1f}")
    return " ".join(parts) + f"{flag} rules={affordable.params_version} {affordable.provenance}"


@dataclass(frozen=True)
class Reconciliation:
    matched_total: float
    unmatched_total: float
    variance_pct: float | None  # matched totals only; None, never fake 0%
    exceptions: tuple[str, ...] = ()


def reconcile_to_atp(
    lines: list[AffordableLine],
    atp: dict[tuple[str, str], float],
    owner_role: str = "TSC Lead + Finance",
) -> Reconciliation:
    matched = unmatched = variance = 0.0
    exceptions: list[str] = []
    for line in lines:
        key = (line.rp, line.month)
        if key not in atp or line.quality is DataQuality.QUARANTINED:
            unmatched += line.affordable_fte
            exceptions.append(f"unmatched {key} quality={line.quality.value} owner={owner_role}")
        else:
            matched += line.affordable_fte
            variance += line.affordable_fte - atp[key]
    return Reconciliation(
        matched, unmatched, variance / matched * 100.0 if matched else None, tuple(exceptions)
    )


def decision_log_entry(
    line: AffordableLine,
    *,
    decision_id: str,
    owner_role: str,
    rationale: str,
    signed_off: bool = False,
) -> dict:
    """Draft entry only; commitment requires explicit owner sign-off."""
    return {
        "decision_id": decision_id,
        "spine_ref": f"{line.rp}/{line.month}",
        "owner": owner_role,
        "sign_off": signed_off,
        "timestamp": datetime.now(UTC).isoformat(),
        "rationale": rationale,
        "quality": line.quality.value,
        "commits_nothing_until_signed": not signed_off,
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    today = date(2027, 1, 15)
    rows = [
        {
            "rp": "RP-A",
            "month": "2027-02",
            "revenue": 100.0,
            "revenue_growth_rate": 0.09,
            "headcount_baseline": 300.0,
            "extract_date": "2027-01-08",
        },
        {
            "rp": "RP-A",
            "month": "2027-02",
            "revenue": 100.0,  # duplicate
            "revenue_growth_rate": 0.09,
            "headcount_baseline": 300.0,
            "extract_date": "2027-01-08",
        },
        {
            "rp": "RP-Z",
            "month": "2027-13",
            "revenue": -1.0,  # unmatched+bad month
            "revenue_growth_rate": 0.0,
            "headcount_baseline": 10.0,
            "extract_date": "2026-11-01",
        },  # also stale
        {
            "rp": "RP-B",
            "month": "2027-02",
            "revenue": 50.0,  # stale
            "revenue_growth_rate": 0.06,
            "headcount_baseline": 200.0,
            "extract_date": "2026-11-01",
        },
    ]
    ing = ingest_extract(rows, today=today, known_rps={"RP-A", "RP-B"})
    assert len(ing.accepted) == 1 and len(ing.quarantined) == 3, ing.exception_report
    real = affordable_line(ing.accepted[0], rp="RP-A", month="2027-02", today=today)
    assert real.quality is DataQuality.REAL and abs(real.affordable_fte - 309.0) < 1e-9
    # Determinism: same inputs + ratio => same result.
    assert real == affordable_line(ing.accepted[0], rp="RP-A", month="2027-02", today=today)
    missing = affordable_line(
        None, rp="RP-B", month="2027-02", today=today, placeholder_baseline=200.0
    )
    assert missing.quality is DataQuality.PLACEHOLDER
    assert "[PLACEHOLDER]" in brief_line(missing, ambition_fte=210.0, atp_fte=205.0)
    try:
        reject_forbidden_columns(["rp", "salary"])
        raise AssertionError("not rejected")
    except ValueError:
        pass
    rec = reconcile_to_atp([real, missing], {("RP-A", "2027-02"): 300.0})
    assert rec.variance_pct is not None
    assert abs(rec.matched_total - 309.0) < 1e-9 and abs(rec.variance_pct - 900.0 / 309.0) < 1e-6
    assert rec.unmatched_total == 200.0 and rec.exceptions
    entry = decision_log_entry(
        real, decision_id="syn-1", owner_role="TSC Lead + Finance", rationale="synthetic check"
    )
    assert entry["commits_nothing_until_signed"] is True
    logger.info("%s", brief_line(real, ambition_fte=320.0, atp_fte=300.0))
    logger.info("%s", brief_line(missing, ambition_fte=210.0, atp_fte=205.0))
    logger.info("exceptions: %s", ing.exception_report)
    logger.info("reconciliation: %s", rec)
    logger.info("ALL CHECKS PASSED")
