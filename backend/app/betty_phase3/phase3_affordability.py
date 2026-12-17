"""Betty Phase 3 — Affordability scaffold (synthetic only).

Pure-Python typed stubs. No client data, no secrets, no payroll/comp fields.
Agents draft; named owners sign off. Missing revenue => placeholder flag.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from enum import Enum

FORBIDDEN_COLUMNS = frozenset({"payroll", "compensation", "salary", "bonus"})


class DataQuality(Enum):
    REAL = "real"
    PLACEHOLDER = "placeholder"
    QUARANTINED = "quarantined"


@dataclass(frozen=True)
class AffordabilityParams:
    """Versioned rule parameters (rules sprint owns the values)."""

    cap_ratio: float = 1.0 / 3.0  # ~1/3 of revenue growth; confirm in sprint
    version: str = "synthetic-v0"
    stale_after_days: int = 35


@dataclass(frozen=True)
class RevenueLine:
    rp: str
    month: str  # YYYY-MM
    revenue: float
    revenue_growth_rate: float  # decimal, e.g. 0.09
    headcount_baseline: float
    extract_date: date
    source: str = "synthetic-extract"
    owner_role: str = "TSC Lead + Finance"


@dataclass(frozen=True)
class AffordableLine:
    rp: str
    month: str
    headcount_cap: float
    affordable_fte: float
    quality: DataQuality
    params_version: str
    note: str = ""


def reject_forbidden_columns(columns: list[str]) -> None:
    bad = FORBIDDEN_COLUMNS.intersection(c.strip().lower() for c in columns)
    if bad:
        raise ValueError(f"forbidden payroll/comp columns present: {sorted(bad)}")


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
    """Affordable FTE = baseline * (1 + cap_ratio * growth). Stub formula;
    exact rounding/negative-growth handling is a rules-sprint decision."""
    if line is None:
        cap = placeholder_baseline * (1.0 + params.cap_ratio * placeholder_growth_rate)
        return AffordableLine(rp, month, cap, cap, DataQuality.PLACEHOLDER,
                              params.version, "PLACEHOLDER: revenue extract missing")
    if line.revenue < 0 or line.headcount_baseline < 0:
        return AffordableLine(rp, month, 0.0, 0.0, DataQuality.QUARANTINED,
                              params.version, "negative revenue/baseline quarantined")
    if (today - line.extract_date).days > params.stale_after_days:
        return AffordableLine(rp, month, 0.0, 0.0, DataQuality.QUARANTINED,
                              params.version, "stale extract quarantined")
    cap = line.headcount_baseline * (1.0 + params.cap_ratio * line.revenue_growth_rate)
    return AffordableLine(rp, month, cap, cap, DataQuality.REAL, params.version)


def headroom(affordable: AffordableLine, demand_fte: float) -> float:
    """Positive = headroom, negative = shortfall vs ambition/ATP demand."""
    return affordable.affordable_fte - demand_fte


def brief_line(affordable: AffordableLine, demand_fte: float) -> str:
    flag = " [PLACEHOLDER]" if affordable.quality is DataQuality.PLACEHOLDER else ""
    return (f"{affordable.rp} {affordable.month}: affordable={affordable.affordable_fte:.1f} "
            f"demand={demand_fte:.1f} headroom={headroom(affordable, demand_fte):+.1f}"
            f"{flag} rules={affordable.params_version}")


if __name__ == "__main__":
    demo = RevenueLine("RP-A", "2027-02", 100.0, 0.09, 300.0, date(2027, 1, 8))
    print(brief_line(affordable_line(demo, rp="RP-A", month="2027-02",
                                     today=date(2027, 1, 15)), demand_fte=320.0))
    print(brief_line(affordable_line(None, rp="RP-B", month="2027-02",
                                     today=date(2027, 1, 15),
                                     placeholder_baseline=200.0), demand_fte=210.0))
