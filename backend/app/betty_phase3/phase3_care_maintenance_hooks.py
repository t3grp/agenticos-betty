"""Betty Phase 3 care/maintenance hooks scaffold. Synthetic only, stdlib only.

Evaluates CARE-01..CARE-07/CARE-10 from specs/phase3-care-maintenance-hooks.md
over a synthetic monthly-cycle snapshot. Hooks alert/block only; they never
auto-commit or auto-fix. No network, secrets, or real person/client data.
"""
from __future__ import annotations

import json
from dataclasses import dataclass


@dataclass
class CycleSnapshot:
    extract_age_days: int
    daily_route: bool = False
    quarantine_pct: float = 0.0
    unmatched_join_pct: float = 0.0
    prior_unmatched_join_pct: float = 0.0
    max_reconciliation_variance_pct: float = 0.0
    provenance_complete_pct: float = 100.0
    unsigned_commitments_over_sla: int = 0
    revenue_extract_loaded: bool = True
    invalid_output_rows: int = 0


@dataclass
class Alert:
    hook: str
    severity: str  # block | warn
    detail: str
    owner_role: str


def evaluate(s: CycleSnapshot, quarantine_threshold=5.0, variance_threshold=5.0) -> list[Alert]:
    alerts: list[Alert] = []
    fresh_limit = 2 if s.daily_route else 35  # CARE-01
    if s.extract_age_days > fresh_limit:
        alerts.append(Alert("CARE-01", "warn", f"extract {s.extract_age_days}d old", "TP&O"))
    if s.quarantine_pct > quarantine_threshold:  # CARE-02
        alerts.append(Alert("CARE-02", "block", f"quarantine {s.quarantine_pct}%", "TP&O"))
    if s.unmatched_join_pct > s.prior_unmatched_join_pct:  # CARE-03
        alerts.append(Alert("CARE-03", "warn", "unmatched join % rising", "TP&O"))
    if s.max_reconciliation_variance_pct > variance_threshold:  # CARE-04
        alerts.append(Alert("CARE-04", "block", "reconciliation drift", "CG Lead"))
    if s.provenance_complete_pct < 100.0:  # CARE-05
        alerts.append(Alert("CARE-05", "block", "provenance incomplete", "TP&O"))
    if s.unsigned_commitments_over_sla:  # CARE-06
        alerts.append(Alert("CARE-06", "warn",
                            f"{s.unsigned_commitments_over_sla} unsigned over SLA", "RP"))
    if not s.revenue_extract_loaded:  # CARE-07
        alerts.append(Alert("CARE-07", "warn", "affordability placeholder", "TSC/Finance"))
    if s.invalid_output_rows:  # CARE-10
        alerts.append(Alert("CARE-10", "block", f"{s.invalid_output_rows} invalid rows", "TP&O"))
    return alerts


if __name__ == "__main__":
    clean = CycleSnapshot(extract_age_days=7)
    stale = CycleSnapshot(extract_age_days=40, quarantine_pct=9.0,
                          revenue_extract_loaded=False, provenance_complete_pct=98.0)
    for label, snap in [("clean", clean), ("stale", stale)]:
        print(json.dumps({"scenario": label,
                          "alerts": [a.__dict__ for a in evaluate(snap)]}, indent=2))
